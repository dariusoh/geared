import * as crypto from 'crypto';
import { parse, ParseError } from 'jsonc-parser';
import * as os from 'os';
import * as vscode from 'vscode';
import {
  describeConfig,
  describeRunnables,
  GearedConfig,
  lookSettingsOf,
  mergeByKey,
  mergeConfigs,
  mergeNamed,
  normalizeConfig,
  Snippet,
  STARTER_CONFIG,
  stripWorkspaceShells,
  TerminalSpec,
} from '../core/config';
import { applySettings, setAccent } from './look';
import { checkWorkspaceExtensions, editExtensionsJson } from './extensions';
import { syncWorkspaceShortcuts } from './shortcuts';
import { openStartupLayout } from './terminals';
import { cfg, command, Ctx, report, setUser, userValue, workspaceId } from './shared';

const APPROVED_KEY = 'geared.approvedConfig';
const UPSELL_KEY = 'geared.configUpsellShown';
const FILE = ['.vscode', 'geared.json'];
const MAX_RUN_LINES = 40;

interface Loaded {
  config: GearedConfig;
  problems: string[];
  hash: string;
  files: vscode.Uri[];
}

/** Read and merge .vscode/geared.json from every folder of the window. */
export async function loadWorkspaceConfig(): Promise<Loaded | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  let merged: GearedConfig | undefined;
  const problems: string[] = [];
  const files: vscode.Uri[] = [];
  const hash = crypto.createHash('sha256');
  for (const f of folders) {
    const uri = vscode.Uri.joinPath(f.uri, ...FILE);
    let text: string;
    try {
      text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
    } catch {
      continue;
    }
    files.push(uri);
    hash.update(uri.toString()).update(text);
    const errors: ParseError[] = [];
    const raw = parse(text, errors, { allowTrailingComma: true });
    if (errors.length) {
      problems.push(`${f.name}: .vscode/geared.json has a syntax error`);
      continue;
    }
    const n = normalizeConfig(raw);
    problems.push(...[...n.problems, ...stripWorkspaceShells(n.config)].map((p) => `${f.name}: ${p}`));
    merged = merged ? mergeConfigs(merged, n.config) : n.config;
  }
  return merged ? { config: merged, problems, hash: hash.digest('hex'), files } : undefined;
}

export class WorkspaceConfigController implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private startupDone = false;
  private busy = false;

  constructor(private readonly ctx: Ctx) {
    const watcher = vscode.workspace.createFileSystemWatcher('**/.vscode/geared.json');
    const again = () => void this.check(false);
    this.disposables.push(
      watcher,
      watcher.onDidChange(again),
      watcher.onDidCreate(again),
      watcher.onDidDelete(again),
      vscode.workspace.onDidGrantWorkspaceTrust(again),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        void vscode.commands.executeCommand('setContext', 'geared.workspaceId', workspaceId() ?? '');
        again();
      }),
    );
    void vscode.commands.executeCommand('setContext', 'geared.workspaceId', workspaceId() ?? '');
  }

  /** Read the file and apply it when allowed. `manual`: the user asked, so ask even when set to "never". */
  async check(manual: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.run(manual);
    } catch (e) {
      report(this.ctx, 'workspace config', e);
    } finally {
      this.busy = false;
    }
  }

  private async run(manual: boolean): Promise<void> {
    if (!vscode.workspace.isTrusted) {
      this.ctx.ws.config = undefined;
      this.ctx.changed.fire();
      if (manual) void vscode.window.showWarningMessage('Geared reads .vscode/geared.json only in trusted folders.');
      return;
    }
    const loaded = await loadWorkspaceConfig();
    if (!loaded) {
      if (this.ctx.ws.config) {
        this.ctx.ws.config = undefined;
        await syncWorkspaceShortcuts(this.ctx, []);
        this.ctx.changed.fire();
      }
      if (manual) {
        const c = await vscode.window.showInformationMessage('Geared: this folder has no .vscode/geared.json.', 'Create One');
        if (c) await createWorkspaceConfig(this.ctx);
      }
      return;
    }
    const mode = cfg<'ask' | 'always' | 'never'>('workspaceConfig.apply', 'ask');
    if (mode === 'never' && !manual) return;
    if (!this.ctx.license.isPro()) {
      if (manual) {
        await this.ctx.license.require('workspaceConfig');
      } else if (this.ctx.context.workspaceState.get<string>(UPSELL_KEY) !== loaded.hash) {
        await this.ctx.context.workspaceState.update(UPSELL_KEY, loaded.hash);
        void vscode.window
          .showInformationMessage('This folder has a Geared config (.vscode/geared.json). Applying it is part of Geared Pro.', 'Get Pro', 'I Already Sponsor')
          .then((c) => (c === 'Get Pro' ? this.ctx.license.subscribe() : c ? this.ctx.license.activate() : undefined));
      }
      if (!this.ctx.license.isPro()) return;
    }
    const approved = this.ctx.context.workspaceState.get<string>(APPROVED_KEY);
    const changed = approved !== loaded.hash;
    const needsConfirm = manual || (mode === 'ask' && changed);
    if (needsConfirm && !(await this.confirm(loaded, manual))) return;
    await this.apply(loaded, changed || manual);
    await this.ctx.context.workspaceState.update(APPROVED_KEY, loaded.hash);
  }

  private async confirm(loaded: Loaded, manual: boolean): Promise<boolean> {
    const lines = describeConfig(loaded.config);
    const look = lookSettingsOf(loaded.config);
    if (look.refused.length) lines.push(`Skip ${look.refused.length} setting(s) Geared does not apply from a file: ${look.refused.join(', ')}`);
    const runs = describeRunnables(loaded.config);
    if (runs.length) {
      const shown = runs.slice(0, MAX_RUN_LINES);
      lines.push('', 'Commands and terminal text it can run:', ...shown.map((r) => `  ${r}`));
      if (runs.length > shown.length) lines.push(`  …and ${runs.length - shown.length} more. Choose "Open the File" to read them all.`);
    }
    if (loaded.problems.length) lines.push('', 'Problems:', ...loaded.problems);
    const choice = await vscode.window.showInformationMessage(
      manual ? 'Apply .vscode/geared.json?' : 'This folder has a Geared config (.vscode/geared.json). Apply it?',
      { modal: true, detail: lines.join('\n') || 'It is empty.' },
      'Apply',
      'Open the File',
    );
    if (choice === 'Open the File' && loaded.files[0]) {
      await vscode.window.showTextDocument(loaded.files[0]);
    }
    return choice === 'Apply';
  }

  private async apply(loaded: Loaded, changed: boolean): Promise<void> {
    const c = loaded.config;
    this.ctx.ws.config = c;
    this.ctx.changed.fire();
    if (changed) {
      const look = lookSettingsOf(c);
      if (Object.keys(look.safe).length) await applySettings(this.ctx, look.safe, 'workspace', 'Workspace config look');
      if (c.gui?.accent) await setAccent(this.ctx, c.gui.accent, 'workspace');
      await syncWorkspaceShortcuts(this.ctx, c.shortcuts?.keys);
    }
    if (!this.startupDone && c.terminal?.openOnStartup) {
      openStartupLayout(this.ctx, c.terminal.openOnStartup);
    }
    this.startupDone = true;
    if (c.extensions?.required?.length || c.extensions?.unwanted?.length) await checkWorkspaceExtensions(this.ctx, true);
    this.ctx.log.appendLine(`workspace config applied${changed ? ' (changed)' : ''} from ${loaded.files.map((f) => f.fsPath).join(', ')}`);
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}

async function createWorkspaceConfig(ctx: Ctx): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) throw new Error('Open a folder first');
  const uri = vscode.Uri.joinPath(folder.uri, ...FILE);
  try {
    await vscode.workspace.fs.stat(uri);
  } catch {
    const body = { $schema: 'https://dariusoh.github.io/geared/geared.schema.json', ...STARTER_CONFIG };
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(folder.uri, '.vscode'));
    await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(body, null, 2) + '\n', 'utf8'));
    ctx.log.appendLine(`created ${uri.fsPath}`);
  }
  await vscode.window.showTextDocument(uri);
  const selfId = ctx.context.extension.id;
  void vscode.window
    .showInformationMessage(
      'Geared: edit the file, save it, then run "Geared: Apply Workspace Config". Commit it to share it with your team.',
      'Recommend Geared in .vscode/extensions.json',
    )
    .then(async (pick) => {
      if (pick) {
        try {
          await editExtensionsJson(selfId, 'recommendations');
        } catch (e) {
          report(ctx, 'recommend extension', e);
        }
      }
    });
}

// ---------- export / import ----------

async function exportSetup(ctx: Ctx): Promise<void> {
  if (!(await ctx.license.require('setupTransfer'))) return;
  const ids = vscode.extensions.all.filter((e) => !(e.packageJSON as { isBuiltin?: boolean }).isBuiltin).map((e) => e.id);
  const out: GearedConfig & { $schema: string } = {
    $schema: 'https://dariusoh.github.io/geared/geared.schema.json',
    gui: {
      layouts: userValue('layouts') ?? {},
      statusButtons: userValue('statusButtons') ?? [],
    },
    shortcuts: { macros: userValue('macros') ?? {} },
    terminal: { layouts: userValue('terminal.layouts') ?? {}, snippets: userValue('terminal.snippets') ?? [] },
    extensions: { sets: { ...(userValue<Record<string, string[]>>('extensionSets') ?? {}), ['exported-' + new Date().toISOString().slice(0, 10)]: ids } },
  };
  const uri = await vscode.window.showSaveDialog({
    title: 'Export your Geared setup',
    defaultUri: vscode.Uri.joinPath(vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(os.homedir()), 'my-setup.geared.json'),
    filters: { 'Geared setup': ['json'] },
  });
  if (!uri) return;
  await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify(out, null, 2) + '\n', 'utf8'));
  void vscode.window.showInformationMessage(`Geared: exported layouts, macros, terminals, snippets, buttons and ${ids.length} extension IDs.`);
}

async function importSetup(ctx: Ctx): Promise<void> {
  if (!(await ctx.license.require('setupTransfer'))) return;
  const [uri] = (await vscode.window.showOpenDialog({ title: 'Import a Geared setup', canSelectMany: false, filters: { 'Geared setup': ['json'] } })) ?? [];
  if (!uri) return;
  const errors: ParseError[] = [];
  const raw = parse(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'), errors, { allowTrailingComma: true });
  if (errors.length) throw new Error('That file is not valid JSON');
  const { config: c, problems } = normalizeConfig(raw);
  const counts = [
    `${Object.keys(c.gui?.layouts ?? {}).length} layouts`,
    `${Object.keys(c.shortcuts?.macros ?? {}).length} macros`,
    `${Object.keys(c.terminal?.layouts ?? {}).length} terminal layouts`,
    `${c.terminal?.snippets?.length ?? 0} snippets`,
    `${c.gui?.statusButtons?.length ?? 0} status buttons`,
    `${Object.keys(c.extensions?.sets ?? {}).length} extension sets`,
  ];
  const macroTerminal = Object.entries(c.shortcuts?.macros ?? {}).flatMap(([n, steps]) =>
    steps.filter((s) => s && typeof s === 'object' && 'terminal' in (s as object)).map((s) => `  macro ${n}: ${(s as { terminal: string }).terminal}`),
  );
  const ok = await vscode.window.showInformationMessage(
    `Import ${uri.path.split('/').pop()} into your user settings?`,
    {
      modal: true,
      detail: [
        `Adds ${counts.join(', ')}. Items with the same name are replaced.`,
        ...(macroTerminal.length ? ['', 'Terminal commands in its macros:', ...macroTerminal] : []),
        ...(problems.length ? ['', 'Problems:', ...problems] : []),
      ].join('\n'),
    },
    'Import',
  );
  if (ok !== 'Import') return;
  await setUser('layouts', mergeNamed(userValue<Record<string, Record<string, unknown>>>('layouts'), c.gui?.layouts));
  await setUser('macros', mergeNamed(userValue<Record<string, unknown[]>>('macros'), c.shortcuts?.macros));
  await setUser('terminal.layouts', mergeNamed(userValue<Record<string, TerminalSpec[]>>('terminal.layouts'), c.terminal?.layouts));
  await setUser('terminal.snippets', mergeByKey(userValue<Snippet[]>('terminal.snippets'), c.terminal?.snippets, (s) => s.label));
  await setUser('statusButtons', [...(userValue<unknown[]>('statusButtons') ?? []), ...(c.gui?.statusButtons ?? [])]);
  await setUser('extensionSets', mergeNamed(userValue<Record<string, string[]>>('extensionSets'), c.extensions?.sets));
  ctx.changed.fire();
  const sets = Object.keys(c.extensions?.sets ?? {});
  const next = await vscode.window.showInformationMessage('Geared: setup imported.', ...(sets.length ? ['Install an Extension Set'] : []));
  if (next) await vscode.commands.executeCommand('geared.installExtensionSet');
}

export function registerWorkspace(ctx: Ctx): WorkspaceConfigController {
  const controller = new WorkspaceConfigController(ctx);
  ctx.context.subscriptions.push(controller);
  command(ctx, 'geared.applyWorkspaceConfig', () => controller.check(true));
  command(ctx, 'geared.createWorkspaceConfig', () => createWorkspaceConfig(ctx));
  command(ctx, 'geared.exportSetup', () => exportSetup(ctx));
  command(ctx, 'geared.importSetup', () => importSetup(ctx));
  return controller;
}
