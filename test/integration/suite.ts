// Checks that run inside a real VS Code window. Loaded by runTests.ts through --extensionTestsPath.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'jsonc-parser';
import * as vscode from 'vscode';
import { bindingsFromJson, effectiveBindings, findConflicts } from '../../src/core/keys';
import { addBindings, removeBindings } from '../../src/features/keybindingsFile';
import { applySettings, undo } from '../../src/features/look';
import type { Ctx } from '../../src/features/shared';

const ID = 'dariusoh.geared';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(what: string, check: () => boolean, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await sleep(100);
  }
  assert.fail(`timed out waiting for ${what}`);
}

/** True when `ours` is "!X" and every branch of `theirs` requires X, so both can never apply at once. */
function exclusive(ours: string | undefined, theirs: string | undefined): boolean {
  const m = /^!\s*([\w.]+)$/.exec((ours ?? '').trim());
  if (!m || !theirs) return false;
  return theirs.split('||').every((branch) => branch.split('&&').some((term) => term.trim() === m[1]));
}

function manifest(): { contributes: { commands: { command: string }[]; keybindings: { key: string; mac?: string; command: string; when?: string }[] } } {
  return JSON.parse(readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8'));
}

let ctx: Ctx;

const checks: [string, () => Promise<void>][] = [
  [
    'activates and hands back its context',
    async () => {
      const ext = vscode.extensions.getExtension<{ ctx: Ctx }>(ID);
      assert.ok(ext, `${ID} is not loaded`);
      const api = await ext.activate();
      assert.ok(api?.ctx?.license, 'activate() returned no context');
      ctx = api.ctx;
    },
  ],
  [
    'registers every command in package.json',
    async () => {
      const have = new Set(await vscode.commands.getCommands(true));
      const missing = manifest().contributes.commands.map((c) => c.command).filter((c) => !have.has(c));
      assert.deepEqual(missing, []);
    },
  ],
  [
    'its ctrl+alt+g chords clash with no default binding',
    async () => {
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.parse('vscode://defaultsettings/keybindings.json'));
      if (process.env.GEARED_DUMP_DEFAULTS) writeFileSync(process.env.GEARED_DUMP_DEFAULTS, doc.getText());
      const all = bindingsFromJson(parse(doc.getText(), [], { allowTrailingComma: true }), 'default');
      assert.ok(all.some((b) => b.command === 'geared.openStudio'), 'Geared bindings are missing from the defaults list');
      const others = effectiveBindings(all.filter((b) => !b.command.startsWith('geared.')), []);
      const mac = process.platform === 'darwin';
      const clashes = manifest().contributes.keybindings.flatMap((k) => {
        const key = (mac && k.mac) || k.key;
        return findConflicts(key, others)
          .filter((c) => !exclusive(k.when, c.binding.when))
          .map((c) => `${key} vs ${c.binding.key} (${c.binding.command}, when ${c.binding.when ?? 'always'})`);
      });
      assert.deepEqual(clashes, []);
    },
  ],
  [
    "writes to the user's keybindings.json and takes it back out, keeping comments",
    async () => {
      const entry = { key: 'ctrl+alt+g ctrl+alt+9', command: 'geared.openStudio', when: 'editorTextFocus' };
      await addBindings([entry]);
      const doc = vscode.window.activeTextEditor!.document;
      const before = doc.getText();
      assert.match(before, /ctrl\+alt\+g ctrl\+alt\+9/);
      assert.equal(doc.isDirty, false, 'the file was left unsaved');
      const comments = before.match(/\/\/.*$/gm) ?? [];
      assert.equal(await removeBindings([entry]), 1);
      const after = doc.getText();
      assert.doesNotMatch(after, /ctrl\+alt\+g ctrl\+alt\+9/);
      assert.deepEqual(after.match(/\/\/.*$/gm) ?? [], comments);
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    },
  ],
  [
    'starts a new profile on the Pro trial',
    async () => {
      assert.equal(ctx.license.isPro(), true);
    },
  ],
  [
    'applies a setting and undoes it',
    async () => {
      const conf = () => vscode.workspace.getConfiguration('editor').inspect<number>('fontSize')?.globalValue;
      assert.equal(conf(), undefined);
      const skipped = await applySettings(ctx, { 'editor.fontSize': 19, 'not.a.real.setting': 1 }, 'global', 'test');
      assert.deepEqual(skipped, ['not.a.real.setting']);
      assert.equal(conf(), 19);
      assert.equal(await undo(ctx), 'test');
      assert.equal(conf(), undefined);
    },
  ],
  [
    'opens the Studio page',
    async () => {
      await vscode.commands.executeCommand('geared.openStudio');
      const studio = () =>
        vscode.window.tabGroups.all
          .flatMap((g) => g.tabs)
          .some((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith('geared.studio'));
      await until('the Studio tab', studio);
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    },
  ],
  [
    'focus follows mouse moves focus to the group under a hover',
    async () => {
      const ws = process.env.GEARED_TEST_WORKSPACE!;
      const geared = vscode.workspace.getConfiguration('geared');
      await geared.update('focusFollowsMouse.enabled', true, vscode.ConfigurationTarget.Global);
      // The earlier checks edited files; wait out the typing guard instead of switching it off.
      await sleep(1600);
      const a = await vscode.workspace.openTextDocument(join(ws, 'src', 'a.txt'));
      const b = await vscode.workspace.openTextDocument(join(ws, 'src', 'b.txt'));
      await vscode.window.showTextDocument(a, { viewColumn: vscode.ViewColumn.One });
      await vscode.window.showTextDocument(b, { viewColumn: vscode.ViewColumn.Two, preserveFocus: true });
      assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, a.uri.fsPath);
      await vscode.commands.executeCommand('vscode.executeHoverProvider', b.uri, new vscode.Position(0, 2));
      await until('focus to move to b.txt', () => vscode.window.activeTextEditor?.document.uri.fsPath === b.uri.fsPath);
      assert.equal(vscode.window.activeTextEditor?.viewColumn, vscode.ViewColumn.Two);
      await geared.update('focusFollowsMouse.enabled', undefined, vscode.ConfigurationTarget.Global);
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    },
  ],
];

export async function run(): Promise<void> {
  const failed: string[] = [];
  for (const [name, fn] of checks) {
    const t = Date.now();
    try {
      await fn();
      console.log(`ok - ${name} (${Date.now() - t} ms)`);
    } catch (e) {
      failed.push(name);
      console.log(`not ok - ${name}\n  ${e instanceof Error ? (e.stack ?? e.message).split('\n').slice(0, 6).join('\n  ') : String(e)}`);
    }
  }
  console.log(`# integration: ${checks.length - failed.length} passed, ${failed.length} failed`);
  if (failed.length) throw new Error(`${failed.length} integration check(s) failed`);
}
