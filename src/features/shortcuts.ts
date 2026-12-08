import * as vscode from 'vscode';
import { classify, CoachEvent, CoachState, emptyCoachState, observe, TIPS } from '../core/coach';
import type { ShortcutSpec } from '../core/config';
import { Binding, effectiveBindings, findConflicts, normalizeKey, prettyKey } from '../core/keys';
import { describeStep, findCycle, MAX_DEPTH, MacroStep, parseMacro } from '../core/macro';
import { FREE_LIMITS } from '../license/plan';
import { addBindings, defaultBindings, KeyEntry, openUserKeybindings, removeBindings, userBindingsFrom } from './keybindingsFile';
import { allMacros, allowCount, cfg, command, Ctx, fillTemplate, sendToTerminal, setUser, userValue, workspaceId } from './shared';

const ADDED_KEY = 'geared.addedBindings.v1';
const WS_KEY = 'geared.workspaceBindings.v1';
const COACH_KEY = 'geared.coach.v1';

/** Popular keymaps, so people coming from another editor keep their muscle memory. */
export const KEYMAPS: { id: string; label: string }[] = [
  { id: 'vscodevim.vim', label: 'Vim' },
  { id: 'tuttieee.emacs-mcx', label: 'Emacs' },
  { id: 'k--kato.intellij-idea-keybindings', label: 'IntelliJ IDEA / JetBrains' },
  { id: 'ms-vscode.sublime-keybindings', label: 'Sublime Text' },
  { id: 'ms-vscode.vs-keybindings', label: 'Visual Studio' },
  { id: 'ms-vscode.atom-keybindings', label: 'Atom' },
  { id: 'alphabotsec.vscode-eclipse-keybindings', label: 'Eclipse' },
  { id: 'ms-vscode.notepadplusplus-keybindings', label: 'Notepad++' },
];

export function addedBindings(ctx: Ctx): KeyEntry[] {
  return ctx.context.globalState.get<KeyEntry[]>(ADDED_KEY, []);
}

const userCommands = async () => (await vscode.commands.getCommands(true)).filter((c) => !c.startsWith('_')).sort();

// ---------- macros ----------

async function runSteps(ctx: Ctx, name: string, depth: number): Promise<void> {
  const macros = allMacros(ctx);
  if (!(name in macros)) {
    throw new Error(`No macro named "${name}"`);
  }
  const cycle = findCycle(name, macros);
  if (cycle) {
    throw new Error(`Macro "${name}" calls itself: ${cycle.join(' → ')}`);
  }
  const { steps, errors } = parseMacro(macros[name]);
  if (errors.length) {
    throw new Error(`Macro "${name}": ${errors.join('; ')}`);
  }
  for (const step of steps) {
    await runStep(ctx, step, depth);
  }
}

async function runStep(ctx: Ctx, step: MacroStep, depth: number): Promise<void> {
  switch (step.kind) {
    case 'command':
      if (step.args === undefined) await vscode.commands.executeCommand(step.command);
      else await vscode.commands.executeCommand(step.command, step.args);
      return;
    case 'terminal': {
      const text = await fillTemplate(step.text);
      if (text === undefined) throw new Error('Macro stopped');
      await sendToTerminal(text, step.terminal);
      return;
    }
    case 'type':
      await vscode.commands.executeCommand('type', { text: step.text });
      return;
    case 'wait':
      await new Promise((r) => setTimeout(r, step.ms));
      return;
    case 'macro':
      if (depth >= MAX_DEPTH) throw new Error(`Macros nest at most ${MAX_DEPTH} deep`);
      await runSteps(ctx, step.name, depth + 1);
      return;
  }
}

export async function runMacro(ctx: Ctx, name?: string): Promise<void> {
  const macros = allMacros(ctx);
  const names = Object.keys(macros);
  let chosen = typeof name === 'string' ? name : undefined;
  if (!chosen) {
    if (!names.length) {
      const c = await vscode.window.showInformationMessage('Geared: you have no macros yet.', 'New Macro');
      if (c) await vscode.commands.executeCommand('geared.newMacro');
      return;
    }
    const pick = await vscode.window.showQuickPick(
      names.map((n) => ({ label: n, detail: parseMacro(macros[n]).steps.map(describeStep).join('  →  ') })),
      { placeHolder: 'Run a macro' },
    );
    chosen = pick?.label;
  }
  if (!chosen) return;
  if (!(await allowCount(ctx, names.indexOf(chosen) + 1, FREE_LIMITS.macros, 'macros'))) return;
  await runSteps(ctx, chosen, 0);
}

async function pickCommand(placeHolder: string): Promise<string | undefined> {
  const cmds = await userCommands();
  const pick = await vscode.window.showQuickPick(cmds, { placeHolder, matchOnDescription: true });
  return pick;
}

async function newMacro(ctx: Ctx): Promise<void> {
  const name = (await vscode.window.showInputBox({ prompt: 'Macro name', placeHolder: 'e.g. save-and-test', ignoreFocusOut: true }))?.trim();
  if (!name) return;
  const own = { ...(userValue<Record<string, unknown[]>>('macros') ?? {}) };
  if (!own[name] && !(await allowCount(ctx, Object.keys(own).length + 1, FREE_LIMITS.macros, 'macros'))) return;
  const steps: unknown[] = [];
  for (;;) {
    const pick = await vscode.window.showQuickPick(
      [
        { label: '$(symbol-event) Run a command', id: 'command' },
        { label: '$(terminal) Run text in the terminal', id: 'terminal' },
        { label: '$(edit) Type text into the editor', id: 'type' },
        { label: '$(watch) Wait', id: 'wait' },
        { label: '$(play) Run another macro', id: 'macro' },
        { label: steps.length ? `$(check) Done (${steps.length} step${steps.length === 1 ? '' : 's'})` : '$(close) Cancel', id: 'done' },
      ],
      { placeHolder: `Macro "${name}": step ${steps.length + 1}`, ignoreFocusOut: true },
    );
    if (!pick || pick.id === 'done') break;
    if (pick.id === 'command') {
      const c = await pickCommand('Command to run');
      if (c) steps.push(c);
    } else if (pick.id === 'terminal') {
      const t = await vscode.window.showInputBox({ prompt: 'Terminal command (${file}, ${workspaceFolder}, ${input:Question} work here)', ignoreFocusOut: true });
      if (t) steps.push({ terminal: t });
    } else if (pick.id === 'type') {
      const t = await vscode.window.showInputBox({ prompt: 'Text to type', ignoreFocusOut: true });
      if (t) steps.push({ type: t });
    } else if (pick.id === 'wait') {
      const t = await vscode.window.showInputBox({ prompt: 'Milliseconds to wait', value: '300', validateInput: (v) => (/^\d+$/.test(v) ? undefined : 'A whole number') });
      if (t) steps.push({ wait: Number(t) });
    } else if (pick.id === 'macro') {
      const others = Object.keys(allMacros(ctx)).filter((m) => m !== name);
      const m = others.length ? await vscode.window.showQuickPick(others, { placeHolder: 'Macro to run' }) : undefined;
      if (m) steps.push({ macro: m });
    }
  }
  if (!steps.length) return;
  own[name] = steps;
  await setUser('macros', own);
  ctx.changed.fire();
  const c = await vscode.window.showInformationMessage(`Geared: saved macro "${name}" (${steps.length} steps).`, 'Give It a Shortcut', 'Run It Now');
  if (c === 'Give It a Shortcut') await addShortcut(ctx, { macro: name });
  else if (c === 'Run It Now') await runMacro(ctx, name);
}

// ---------- shortcuts ----------

export function platformKey(spec: Pick<ShortcutSpec, 'key' | 'mac' | 'linux' | 'win'>): string {
  if (process.platform === 'darwin') return spec.mac ?? spec.key;
  if (process.platform === 'linux') return spec.linux ?? spec.key;
  return spec.win ?? spec.key;
}

async function askKey(title: string): Promise<string | undefined> {
  const v = await vscode.window.showInputBox({
    title,
    prompt: 'Type the keys as words, e.g. ctrl+alt+j or ctrl+k ctrl+j (a two-part chord)',
    ignoreFocusOut: true,
    validateInput: (v) => {
      const n = normalizeKey(v);
      if (!n.ok) return n.error;
      return n.error ? { message: `${n.key}: ${n.error}`, severity: vscode.InputBoxValidationSeverity.Warning } : undefined;
    },
  });
  if (!v) return undefined;
  const n = normalizeKey(v);
  return n.ok ? n.key : undefined;
}

export async function addShortcut(ctx: Ctx, what?: { macro?: string; command?: string; args?: unknown }): Promise<void> {
  let entry: Omit<KeyEntry, 'key'> | undefined;
  if (what?.macro) entry = { command: 'geared.runMacro', args: what.macro };
  else if (what?.command) entry = { command: what.command, args: what.args };
  if (!entry) {
    const kind = await vscode.window.showQuickPick(
      [
        { label: '$(play) A macro', id: 'macro' },
        { label: '$(symbol-event) A command', id: 'command' },
        { label: '$(terminal) Text to run in the terminal', id: 'terminal' },
      ],
      { placeHolder: 'What should the shortcut do?' },
    );
    if (!kind) return;
    if (kind.id === 'macro') {
      const names = Object.keys(allMacros(ctx));
      if (!names.length) {
        void vscode.window.showInformationMessage('Geared: make a macro first (Geared: New Macro).');
        return;
      }
      const m = await vscode.window.showQuickPick(names, { placeHolder: 'Macro' });
      if (m) entry = { command: 'geared.runMacro', args: m };
    } else if (kind.id === 'command') {
      const c = await pickCommand('Command for the shortcut');
      if (c) entry = { command: c };
    } else {
      const t = await vscode.window.showInputBox({ prompt: 'Terminal command to run', ignoreFocusOut: true });
      if (t) entry = { command: 'geared.sendSnippet', args: { command: t } };
    }
  }
  if (!entry) return;
  const key = await askKey(`Shortcut for ${entry.args && typeof entry.args === 'string' ? entry.args : entry.command}`);
  if (!key) return;

  const doc = await openUserKeybindings();
  const all: Binding[] = effectiveBindings(await defaultBindings(), userBindingsFrom(doc));
  const conflicts = findConflicts(key, all, entry.command);
  const extra: KeyEntry[] = [];
  if (conflicts.length) {
    const names = conflicts.slice(0, 6).map((c) => `${c.binding.command}${c.binding.when ? ` (when ${c.binding.when})` : ''}${c.kind === 'prefix' ? ' — chord start' : ''}`);
    const choice = await vscode.window.showWarningMessage(
      `${prettyKey(key)} is already used by ${conflicts.length} binding(s).`,
      { modal: true, detail: names.join('\n') + (conflicts.length > 6 ? `\n…and ${conflicts.length - 6} more` : '') },
      'Use It (Mine Wins)',
      'Use It and Remove Theirs',
    );
    if (!choice) return;
    if (choice === 'Use It and Remove Theirs') {
      for (const c of conflicts.filter((c) => c.kind === 'exact')) {
        extra.push({ key: c.binding.key, command: '-' + c.binding.command, when: c.binding.when });
      }
    }
  }
  const where = await vscode.window.showQuickPick(
    [
      { label: 'Everywhere', when: undefined },
      { label: 'Only when typing in an editor', when: 'editorTextFocus' },
      { label: 'Only in the terminal', when: 'terminalFocus' },
    ],
    { placeHolder: 'Where should it work?' },
  );
  if (!where) return;
  const final: KeyEntry = { key, ...entry, when: where.when };
  await addBindings([...extra, final]);
  await ctx.context.globalState.update(ADDED_KEY, [...addedBindings(ctx), ...extra, final]);
  ctx.changed.fire();
  void vscode.window.showInformationMessage(`Geared: ${prettyKey(key)} is ready. It is in keybindings.json, so it keeps working without Geared.`);
}

async function removeShortcuts(ctx: Ctx): Promise<void> {
  const added = addedBindings(ctx);
  if (!added.length) {
    void vscode.window.showInformationMessage('Geared: no shortcuts added by Geared.');
    return;
  }
  const picks = await vscode.window.showQuickPick(
    added.map((e, i) => ({
      label: prettyKey(e.key),
      description: e.command.startsWith('-') ? `removal of ${e.command.slice(1)}` : e.command + (typeof e.args === 'string' ? ` ${e.args}` : ''),
      detail: e.when,
      i,
    })),
    { canPickMany: true, placeHolder: 'Shortcuts to remove from keybindings.json' },
  );
  if (!picks?.length) return;
  const chosen = picks.map((p) => added[p.i]);
  const n = await removeBindings(chosen);
  await ctx.context.globalState.update(ADDED_KEY, added.filter((_e, i) => !picks.some((p) => p.i === i)));
  ctx.changed.fire();
  void vscode.window.showInformationMessage(`Geared: removed ${n} shortcut(s).`);
}

/** Shortcuts from .vscode/geared.json: written with a when clause that matches only this folder. */
export async function syncWorkspaceShortcuts(ctx: Ctx, keys: ShortcutSpec[] | undefined): Promise<void> {
  const id = workspaceId();
  if (!id) return;
  const all = ctx.context.globalState.get<Record<string, KeyEntry[]>>(WS_KEY, {});
  const before = all[id] ?? [];
  const guard = `geared.workspaceId == '${id}'`;
  const desired: KeyEntry[] = [];
  for (const spec of keys ?? []) {
    const n = normalizeKey(platformKey(spec));
    if (!n.ok || (!spec.command && !spec.macro)) continue;
    desired.push({
      key: n.key,
      command: spec.macro ? 'geared.runMacro' : spec.command!,
      args: spec.macro ? spec.macro : spec.args,
      when: spec.when ? `${guard} && (${spec.when})` : guard,
    });
  }
  if (JSON.stringify(before) === JSON.stringify(desired)) return;
  if (desired.length && !(await ctx.license.require('workspaceShortcuts'))) return;
  if (before.length) await removeBindings(before);
  if (desired.length) await addBindings(desired);
  all[id] = desired;
  if (!desired.length) delete all[id];
  await ctx.context.globalState.update(WS_KEY, all);
}

// ---------- keymaps ----------

async function installKeymap(): Promise<void> {
  const pick = await vscode.window.showQuickPick(
    KEYMAPS.map((k) => ({
      label: k.label,
      description: vscode.extensions.getExtension(k.id) ? 'installed' : k.id,
      id: k.id,
    })),
    { placeHolder: 'Use the shortcuts of the editor you know' },
  );
  if (!pick) return;
  if (vscode.extensions.getExtension(pick.id)) {
    await vscode.commands.executeCommand('extension.open', pick.id);
    return;
  }
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Installing the ${pick.label} keymap…` }, () =>
    Promise.resolve(vscode.commands.executeCommand('workbench.extensions.installExtension', pick.id)),
  );
  void vscode.window.showInformationMessage(`Geared: the ${pick.label} keymap is installed.`);
}

// ---------- Shortcut Coach ----------

async function keyFor(command: string, fallback: string): Promise<string> {
  try {
    const b = (await defaultBindings()).find((d) => d.command === command && d.key);
    return prettyKey(b?.key ?? fallback);
  } catch {
    return prettyKey(fallback);
  }
}

const fallbackFor = (rule: string) => {
  const f = TIPS[rule].fallbackKey;
  return process.platform === 'darwin' ? f.mac : process.platform === 'linux' ? f.linux : f.win;
};

function startCoach(ctx: Ctx): void {
  const state: CoachState = { ...emptyCoachState(), ...ctx.context.globalState.get<CoachState>(COACH_KEY, emptyCoachState()) };
  const lastLine = new Map<vscode.TextEditor, number>();
  let pending: { timer: NodeJS.Timeout; event: vscode.TextEditorSelectionChangeEvent; fromLine?: number } | undefined;
  let scroll: { editor: vscode.TextEditor; start: number; lines: number; touched: boolean; timer: NodeJS.Timeout } | undefined;

  const feed = async (e: CoachEvent) => {
    if (!cfg('coach.enabled', true)) return;
    const rule = observe(state, e, Date.now(), Math.max(1, cfg('coach.quietMinutes', 20)) * 60_000);
    void ctx.context.globalState.update(COACH_KEY, state);
    if (!rule) return;
    const tip = TIPS[rule];
    const key = await keyFor(tip.command, fallbackFor(rule));
    const choice = await vscode.window.showInformationMessage(`Shortcut Coach: ${key} will ${tip.what}.`, 'Try It', 'Not This Tip', 'Turn Coach Off');
    if (choice === 'Try It') {
      await vscode.commands.executeCommand(tip.command);
    } else if (choice === 'Not This Tip') {
      state.dismissed.push(rule);
      void ctx.context.globalState.update(COACH_KEY, state);
    } else if (choice === 'Turn Coach Off') {
      await setUser('coach.enabled', false);
    }
  };

  const settle = (event: vscode.TextEditorSelectionChangeEvent, fromLine: number | undefined) => {
    const doc = event.textEditor.document;
    const sels = event.selections;
    if (sels.length === 1 && sels[0].isEmpty) {
      if (fromLine !== undefined) void feed({ type: 'mouseJump', fromLine, toLine: sels[0].active.line });
      return;
    }
    const ev: CoachEvent = {
      type: 'mouseSelect',
      selections: sels.map((s) => {
        const word = doc.getWordRangeAtPosition(s.start);
        return {
          startLine: s.start.line,
          startChar: s.start.character,
          endLine: s.end.line,
          endChar: s.end.character,
          isWord: !!word && word.isEqual(s),
        };
      }),
      lineLengths: sels.map((s) => doc.lineAt(s.start.line).text.length),
    };
    if (classify(ev)) void feed(ev);
  };

  ctx.context.subscriptions.push(
    vscode.window.onDidChangeTextEditorSelection((e) => {
      if (scroll && scroll.editor === e.textEditor) scroll.touched = true;
      const prev = lastLine.get(e.textEditor);
      lastLine.set(e.textEditor, e.selections[0]?.active.line ?? 0);
      if (e.kind !== vscode.TextEditorSelectionChangeKind.Mouse) return;
      // A drag sends many events; judge only where it ended.
      const fromLine = pending ? pending.fromLine : prev;
      if (pending) clearTimeout(pending.timer);
      pending = { event: e, fromLine, timer: setTimeout(() => (pending = undefined, settle(e, fromLine)), 400) };
    }),
    vscode.window.onDidChangeTextEditorVisibleRanges((e) => {
      const top = e.visibleRanges[0]?.start.line ?? 0;
      if (!scroll || scroll.editor !== e.textEditor) {
        if (scroll) clearTimeout(scroll.timer);
        scroll = { editor: e.textEditor, start: top, lines: 0, touched: false, timer: setTimeout(() => {}, 0) };
      }
      const s = scroll;
      s.lines = top - s.start;
      clearTimeout(s.timer);
      s.timer = setTimeout(() => {
        scroll = undefined;
        // Only wheel or scroll-bar scrolling: no cursor move during the burst.
        if (!s.touched) void feed({ type: 'scroll', lines: s.lines });
      }, 1200);
    }),
    { dispose: () => { if (pending) clearTimeout(pending.timer); if (scroll) clearTimeout(scroll.timer); } },
  );
}

async function coachTips(ctx: Ctx): Promise<void> {
  const state = ctx.context.globalState.get<CoachState>(COACH_KEY, emptyCoachState());
  const items = await Promise.all(
    Object.values(TIPS).map(async (t) => ({
      label: await keyFor(t.command, fallbackFor(t.rule)),
      description: t.what,
      detail: state.dismissed.includes(t.rule) ? 'tip turned off' : `suggested ${state.shown[t.rule] ?? 0} time(s)`,
      command: t.command,
    })),
  );
  const pick = await vscode.window.showQuickPick(
    [...items, { label: '$(refresh) Turn all tips back on', description: '', detail: undefined, command: '' }],
    { placeHolder: `Shortcut Coach is ${cfg('coach.enabled', true) ? 'on' : 'off'}: pick a tip to try it` },
  );
  if (!pick) return;
  if (!pick.command) {
    state.dismissed = [];
    await ctx.context.globalState.update(COACH_KEY, state);
    return;
  }
  await vscode.commands.executeCommand(pick.command);
}

export function registerShortcuts(ctx: Ctx): void {
  command(ctx, 'geared.runMacro', (name?: string) => runMacro(ctx, name));
  command(ctx, 'geared.newMacro', () => newMacro(ctx));
  command(ctx, 'geared.addShortcut', (what?: { macro?: string; command?: string }) => addShortcut(ctx, what && typeof what === 'object' ? what : undefined));
  command(ctx, 'geared.removeShortcuts', () => removeShortcuts(ctx));
  command(ctx, 'geared.installKeymap', () => installKeymap());
  command(ctx, 'geared.coachTips', () => coachTips(ctx));
  command(ctx, 'geared.toggleCoach', async () => {
    const on = !cfg('coach.enabled', true);
    await setUser('coach.enabled', on);
    void vscode.window.showInformationMessage(`Geared: Shortcut Coach is ${on ? 'on' : 'off'}.`);
  });
  startCoach(ctx);
}
