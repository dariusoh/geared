import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import type { Snippet, StatusButton, TerminalSpec } from '../core/config';
import { APPS, ExternalApp, launchSpec, vscodeExternalSetting } from '../core/external';
import { FREE_LIMITS } from '../license/plan';
import {
  allowCount,
  allSnippets,
  allStatusButtons,
  allTerminalLayouts,
  cfg,
  command,
  Ctx,
  fillTemplate,
  sendToTerminal,
  setUser,
  userValue,
  varContext,
} from './shared';

// ---------- terminal layouts ----------

function resolveCwd(cwd: string | undefined): string | undefined {
  if (!cwd) return varContext().workspaceFolder;
  const ws = varContext().workspaceFolder;
  const filled = cwd.replace(/\$\{workspaceFolder\}/g, ws ?? '').replace(/^~(?=$|[\\/])/, os.homedir());
  return path.isAbsolute(filled) || !ws ? filled : path.join(ws, filled);
}

export async function openTerminalLayout(ctx: Ctx, name: string, opts: { skipExisting?: boolean } = {}): Promise<void> {
  const layouts = allTerminalLayouts(ctx);
  const specs = layouts[name];
  if (!specs) throw new Error(`No terminal layout named "${name}"`);
  if (!(await allowCount(ctx, Object.keys(layouts).indexOf(name) + 1, FREE_LIMITS.terminalLayouts, 'terminal layouts'))) return;
  let previous: vscode.Terminal | undefined;
  let first: vscode.Terminal | undefined;
  for (const spec of specs) {
    if (opts.skipExisting && spec.name && vscode.window.terminals.some((t) => t.name === spec.name)) continue;
    const args = typeof spec.shellArgs === 'string' ? spec.shellArgs : spec.shellArgs?.slice();
    const location: vscode.TerminalOptions['location'] =
      spec.split && previous ? { parentTerminal: previous } : spec.location === 'editor' ? vscode.TerminalLocation.Editor : vscode.TerminalLocation.Panel;
    const t = vscode.window.createTerminal({
      name: spec.name,
      cwd: resolveCwd(spec.cwd),
      shellPath: spec.shellPath,
      shellArgs: args,
      env: spec.env,
      color: spec.color ? new vscode.ThemeColor(spec.color) : undefined,
      iconPath: spec.icon ? new vscode.ThemeIcon(spec.icon) : undefined,
      location,
    });
    if (spec.command) {
      const text = await fillTemplate(spec.command, false);
      if (text !== undefined) t.sendText(text, true);
    }
    previous = t;
    first ??= t;
  }
  first?.show(false);
}

async function pickLayout(ctx: Ctx): Promise<string | undefined> {
  const layouts = allTerminalLayouts(ctx);
  const names = Object.keys(layouts);
  if (!names.length) {
    const c = await vscode.window.showInformationMessage('Geared: no terminal layouts yet. Open the terminals you want, then save them.', 'Save Open Terminals');
    if (c) await vscode.commands.executeCommand('geared.saveTerminalLayout');
    return undefined;
  }
  const pick = await vscode.window.showQuickPick(
    names.map((n) => ({
      label: n,
      detail: layouts[n].map((s) => [s.name ?? 'terminal', s.command ? `runs ${s.command}` : ''].filter(Boolean).join(' ')).join('  |  '),
    })),
    { placeHolder: 'Open a terminal layout' },
  );
  return pick?.label;
}

async function saveTerminalLayout(ctx: Ctx): Promise<void> {
  const open = vscode.window.terminals;
  if (!open.length) {
    void vscode.window.showInformationMessage('Geared: open the terminals you want first (name, color and icon them from the terminal tab menu), then save.');
    return;
  }
  const name = (await vscode.window.showInputBox({ prompt: 'Name for this terminal layout', placeHolder: 'e.g. dev', ignoreFocusOut: true }))?.trim();
  if (!name) return;
  const own = { ...(userValue<Record<string, TerminalSpec[]>>('terminal.layouts') ?? {}) };
  if (!own[name] && !(await allowCount(ctx, Object.keys(own).length + 1, FREE_LIMITS.terminalLayouts, 'terminal layouts'))) return;
  const specs: TerminalSpec[] = open.map((t, i) => {
    const o = t.creationOptions as vscode.TerminalOptions;
    const cwd = typeof o.cwd === 'string' ? vscode.Uri.file(o.cwd) : o.cwd;
    const spec: TerminalSpec = { name: t.name };
    if (cwd?.scheme === 'file') {
      const ws = varContext().workspaceFolder;
      const rel = ws ? path.relative(ws, cwd.fsPath) : '';
      spec.cwd = ws && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel || undefined : cwd.fsPath;
    }
    if (o.shellPath) spec.shellPath = o.shellPath;
    if (o.shellArgs) spec.shellArgs = typeof o.shellArgs === 'string' ? o.shellArgs : [...o.shellArgs];
    if (o.color instanceof vscode.ThemeColor) spec.color = (o.color as unknown as { id: string }).id;
    if (o.iconPath instanceof vscode.ThemeIcon) spec.icon = o.iconPath.id;
    if (i > 0) spec.split = false;
    return spec;
  });
  own[name] = specs;
  await setUser('terminal.layouts', own);
  ctx.changed.fire();
  void vscode.window.showInformationMessage(
    `Geared: saved "${name}" with ${specs.length} terminal(s). Add a "command" or "split": true to any of them in settings.`,
    'Open Settings',
  ).then((c) => c && vscode.commands.executeCommand('workbench.action.openSettingsJson'));
}

// ---------- snippets ----------

export async function sendSnippet(ctx: Ctx, arg?: Partial<Snippet>): Promise<void> {
  let snip: Partial<Snippet> | undefined = arg && typeof arg === 'object' && typeof arg.command === 'string' ? arg : undefined;
  if (!snip) {
    const all = allSnippets(ctx);
    if (!all.length) {
      const c = await vscode.window.showInformationMessage('Geared: no terminal snippets yet.', 'Add a Snippet');
      if (c) await vscode.commands.executeCommand('geared.addSnippet');
      return;
    }
    const pick = await vscode.window.showQuickPick(
      all.map((s, i) => ({ label: s.label, detail: s.command, description: s.terminal ? `→ ${s.terminal}` : '', i })),
      { placeHolder: 'Run a terminal snippet', matchOnDetail: true },
    );
    if (!pick) return;
    if (!(await allowCount(ctx, pick.i + 1, FREE_LIMITS.snippets, 'terminal snippets'))) return;
    snip = all[pick.i];
  }
  const text = await fillTemplate(snip.command!);
  if (text === undefined) return;
  await sendToTerminal(text, snip.terminal);
}

async function addSnippet(ctx: Ctx): Promise<void> {
  const ed = vscode.window.activeTextEditor;
  const selected = ed && !ed.selection.isEmpty ? ed.document.getText(ed.selection).trim() : '';
  const commandText = await vscode.window.showInputBox({
    prompt: 'Command to save. ${file}, ${fileDirname}, ${workspaceFolder}, ${selectedText} and ${input:Question} are filled in when it runs.',
    value: selected,
    ignoreFocusOut: true,
  });
  if (!commandText) return;
  const label = await vscode.window.showInputBox({ prompt: 'Short name', value: commandText.slice(0, 40), ignoreFocusOut: true });
  if (!label) return;
  const own = [...(userValue<Snippet[]>('terminal.snippets') ?? [])];
  const i = own.findIndex((s) => s.label === label);
  if (i < 0 && !(await allowCount(ctx, own.length + 1, FREE_LIMITS.snippets, 'terminal snippets'))) return;
  if (i >= 0) own[i] = { ...own[i], command: commandText };
  else own.push({ label, command: commandText });
  await setUser('terminal.snippets', own);
  ctx.changed.fire();
  void vscode.window.showInformationMessage(`Geared: saved snippet "${label}". Run it with Ctrl+Alt+G N.`);
}

// ---------- external terminal ----------

function onPath(program: string): boolean {
  const exts = process.platform === 'win32' ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';') : [''];
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    for (const ext of exts) {
      if (dir && fs.existsSync(path.join(dir, program + ext.toLowerCase()))) return true;
      if (dir && ext && fs.existsSync(path.join(dir, program + ext))) return true;
    }
  }
  return false;
}

function autoApp(): ExternalApp | undefined {
  if (process.platform === 'win32') return onPath('wt') ? 'windowsTerminal' : undefined;
  if (process.platform === 'darwin') return 'terminalApp';
  for (const a of ['gnomeTerminal', 'konsole', 'kitty', 'alacritty', 'wezterm', 'ghostty'] as ExternalApp[]) {
    const probe = APPS.find((x) => x.id === a)?.probe;
    if (probe && onPath(probe)) return a;
  }
  return undefined;
}

function folderFor(uri?: vscode.Uri): string {
  if (uri?.scheme === 'file') {
    try {
      return fs.statSync(uri.fsPath).isDirectory() ? uri.fsPath : path.dirname(uri.fsPath);
    } catch {
      /* fall through */
    }
  }
  const v = varContext();
  return v.workspaceFolder ?? v.fileDirname ?? os.homedir();
}

export async function openExternalTerminal(ctx: Ctx, uri?: vscode.Uri): Promise<void> {
  if (!(await ctx.license.require('externalTerminal'))) return;
  const cwd = folderFor(uri instanceof vscode.Uri ? uri : undefined);
  const chosen = cfg<string>('terminal.external', 'auto');
  const app = chosen === 'auto' ? autoApp() : (chosen as ExternalApp);
  if (!app) {
    // VS Code's own external terminal (cmd/Terminal/x-terminal-emulator) as the last resort.
    await vscode.commands.executeCommand('workbench.action.terminal.openNativeConsole');
    return;
  }
  const spec = launchSpec(app, process.platform, cwd, cfg('terminal.externalCommand', ''));
  ctx.log.appendLine(`external terminal: ${app} in ${cwd}`);
  if (spec.kind === 'error') throw new Error(spec.message);
  if (spec.kind === 'uri') {
    await vscode.env.openExternal(vscode.Uri.parse(spec.uri));
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const child =
      spec.kind === 'spawn'
        ? spawn(spec.command, spec.args, { cwd, detached: true, stdio: 'ignore', windowsHide: false })
        : spawn(spec.commandLine, { cwd, detached: true, stdio: 'ignore', shell: true });
    child.once('error', (e) => reject(new Error(`Could not start ${app}: ${e.message}. Pick another with "Geared: Choose External Terminal".`)));
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

async function chooseExternalTerminal(): Promise<void> {
  const here = APPS.filter((a) => a.platforms.includes(process.platform));
  const current = cfg<string>('terminal.external', 'auto');
  const pick = await vscode.window.showQuickPick(
    [
      { label: 'Automatic', description: current === 'auto' ? 'current' : '', id: 'auto' as string },
      ...here.map((a) => ({
        label: a.label,
        description: [a.id === current ? 'current' : '', a.probe ? (onPath(a.probe) ? 'found' : 'not found on PATH') : ''].filter(Boolean).join(' · '),
        id: a.id as string,
      })),
    ],
    { placeHolder: 'Which app should "Open in External Terminal" start?' },
  );
  if (!pick) return;
  if (pick.id === 'custom') {
    const line = await vscode.window.showInputBox({
      prompt: 'Command line; ${cwd} is replaced with the folder',
      value: cfg('terminal.externalCommand', ''),
      ignoreFocusOut: true,
      validateInput: (v) => (v.includes('${cwd}') ? undefined : 'Include ${cwd} where the folder goes'),
    });
    if (!line) return;
    await setUser('terminal.externalCommand', line);
  }
  await setUser('terminal.external', pick.id);
  const vs = pick.id === 'auto' ? undefined : vscodeExternalSetting(pick.id as ExternalApp, process.platform);
  if (vs) {
    const c = await vscode.window.showInformationMessage(
      `Use ${pick.label} for VS Code's own "Open New External Terminal" too?`,
      'Yes',
      'No',
    );
    if (c === 'Yes') await vscode.workspace.getConfiguration().update(vs.key, vs.value, vscode.ConfigurationTarget.Global);
  }
}

// ---------- status bar buttons ----------

export class StatusButtons implements vscode.Disposable {
  private items: vscode.StatusBarItem[] = [];
  constructor(private readonly ctx: Ctx) {}

  refresh(): void {
    this.items.forEach((i) => i.dispose());
    this.items = [];
    const all = allStatusButtons(this.ctx);
    const limit = this.ctx.license.isPro() ? Infinity : FREE_LIMITS.statusButtons;
    all.slice(0, limit).forEach(({ button, fromWorkspace }, i) => {
      const item = vscode.window.createStatusBarItem(
        `geared.button.${i}`,
        button.alignment === 'right' ? vscode.StatusBarAlignment.Right : vscode.StatusBarAlignment.Left,
        button.priority ?? 50 - i,
      );
      item.name = `Geared button: ${button.text}`;
      item.text = button.text;
      item.tooltip = (button.tooltip ?? '') + (fromWorkspace ? ' (from .vscode/geared.json)' : '');
      if (button.color) item.color = button.color.startsWith('#') ? button.color : new vscode.ThemeColor(button.color);
      item.command = buttonCommand(button);
      item.show();
      this.items.push(item);
    });
  }

  dispose(): void {
    this.items.forEach((i) => i.dispose());
  }
}

export function buttonCommand(b: StatusButton): vscode.Command | undefined {
  if (b.macro) return { title: b.text, command: 'geared.runMacro', arguments: [b.macro] };
  if (b.terminal) return { title: b.text, command: 'geared.sendSnippet', arguments: [{ command: b.terminal }] };
  if (b.command) return { title: b.text, command: b.command, arguments: b.args === undefined ? [] : [b.args] };
  return undefined;
}

async function addStatusButton(ctx: Ctx): Promise<void> {
  const own = [...(userValue<StatusButton[]>('statusButtons') ?? [])];
  if (!(await allowCount(ctx, own.length + 1, FREE_LIMITS.statusButtons, 'status bar buttons'))) return;
  const kind = await vscode.window.showQuickPick(
    [
      { label: '$(symbol-event) Run a command', id: 'command' },
      { label: '$(play) Run a macro', id: 'macro' },
      { label: '$(terminal) Run text in the terminal', id: 'terminal' },
    ],
    { placeHolder: 'What should the button do?' },
  );
  if (!kind) return;
  const b: Partial<StatusButton> = {};
  if (kind.id === 'command') {
    const cmds = (await vscode.commands.getCommands(true)).filter((c) => !c.startsWith('_')).sort();
    b.command = await vscode.window.showQuickPick(cmds, { placeHolder: 'Command' });
    if (!b.command) return;
  } else if (kind.id === 'macro') {
    const names = Object.keys(cfg<Record<string, unknown>>('macros', {}));
    b.macro = names.length ? await vscode.window.showQuickPick(names, { placeHolder: 'Macro' }) : undefined;
    if (!b.macro) return;
  } else {
    b.terminal = await vscode.window.showInputBox({ prompt: 'Terminal command', ignoreFocusOut: true });
    if (!b.terminal) return;
  }
  const text = await vscode.window.showInputBox({
    prompt: 'Button text. Icons: $(beaker) $(rocket) $(play) $(bug) $(sync) $(cloud-upload) …',
    value: '$(play) ' + (b.macro ?? b.command?.split('.').pop() ?? 'Run'),
    ignoreFocusOut: true,
  });
  if (!text) return;
  own.push({ text, tooltip: b.macro ? `Macro ${b.macro}` : b.terminal ?? b.command, ...b } as StatusButton);
  await setUser('statusButtons', own);
}

export function registerTerminals(ctx: Ctx): StatusButtons {
  command(ctx, 'geared.openTerminalLayout', async (name?: string) => {
    const n = typeof name === 'string' ? name : await pickLayout(ctx);
    if (n) await openTerminalLayout(ctx, n);
  });
  command(ctx, 'geared.saveTerminalLayout', () => saveTerminalLayout(ctx));
  command(ctx, 'geared.sendSnippet', (arg?: Partial<Snippet>) => sendSnippet(ctx, arg));
  command(ctx, 'geared.addSnippet', () => addSnippet(ctx));
  command(ctx, 'geared.openExternalTerminal', (uri?: vscode.Uri) => openExternalTerminal(ctx, uri));
  command(ctx, 'geared.chooseExternalTerminal', () => chooseExternalTerminal());
  command(ctx, 'geared.addStatusButton', () => addStatusButton(ctx));
  const buttons = new StatusButtons(ctx);
  ctx.context.subscriptions.push(buttons);
  return buttons;
}

/** Open the startup terminal layout once terminals restored from the last session have come back. */
export function openStartupLayout(ctx: Ctx, name: string): void {
  if (!name) return;
  const timer = setTimeout(() => {
    openTerminalLayout(ctx, name, { skipExisting: true }).catch((e) => ctx.log.appendLine(`startup layout: ${e}`));
  }, 2000);
  ctx.context.subscriptions.push({ dispose: () => clearTimeout(timer) });
}
