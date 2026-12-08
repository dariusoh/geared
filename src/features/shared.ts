import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import type { GearedConfig, Snippet, StatusButton, TerminalSpec } from '../core/config';
import { mergeByKey, mergeNamed } from '../core/config';
import { inputPrompts, substitute, VarContext } from '../core/vars';
import type { LicenseManager } from '../license/manager';

/** What every feature module gets. */
export interface Ctx {
  context: vscode.ExtensionContext;
  license: LicenseManager;
  log: vscode.OutputChannel;
  /** The applied .vscode/geared.json of this window, if any. */
  ws: { config?: GearedConfig };
  /** Fires when Geared settings, the workspace config or the plan change, so views and buttons redraw. */
  changed: vscode.EventEmitter<void>;
}

export function cfg<T>(key: string, fallback: T): T {
  return vscode.workspace.getConfiguration('geared').get<T>(key, fallback);
}

/** The value in the user's own settings (not merged with the workspace). */
export function userValue<T>(key: string): T | undefined {
  return vscode.workspace.getConfiguration('geared').inspect<T>(key)?.globalValue;
}

export async function setUser(key: string, value: unknown): Promise<void> {
  await vscode.workspace.getConfiguration('geared').update(key, value, vscode.ConfigurationTarget.Global);
}

export function allMacros(ctx: Ctx): Record<string, unknown[]> {
  return mergeNamed(cfg<Record<string, unknown[]>>('macros', {}), ctx.ws.config?.shortcuts?.macros);
}

export function allTerminalLayouts(ctx: Ctx): Record<string, TerminalSpec[]> {
  return mergeNamed(cfg<Record<string, TerminalSpec[]>>('terminal.layouts', {}), ctx.ws.config?.terminal?.layouts);
}

export function allSnippets(ctx: Ctx): Snippet[] {
  const user = cfg<unknown[]>('terminal.snippets', []).filter(
    (s): s is Snippet => !!s && typeof s === 'object' && typeof (s as Snippet).label === 'string' && typeof (s as Snippet).command === 'string',
  );
  return mergeByKey(user, ctx.ws.config?.terminal?.snippets, (s) => s.label);
}

export function allStatusButtons(ctx: Ctx): { button: StatusButton; fromWorkspace: boolean }[] {
  const user = cfg<unknown[]>('statusButtons', []).filter(
    (b): b is StatusButton => !!b && typeof b === 'object' && typeof (b as StatusButton).text === 'string',
  );
  return [
    ...user.map((button) => ({ button, fromWorkspace: false })),
    ...(ctx.ws.config?.gui?.statusButtons ?? []).map((button) => ({ button, fromWorkspace: true })),
  ];
}

export function varContext(): VarContext {
  const ed = vscode.window.activeTextEditor;
  const doc = ed?.document;
  const file = doc && doc.uri.scheme === 'file' ? doc.uri.fsPath : undefined;
  const folder = (doc && vscode.workspace.getWorkspaceFolder(doc.uri)) ?? vscode.workspace.workspaceFolders?.[0];
  const ext = file ? path.extname(file) : undefined;
  return {
    file,
    fileDirname: file ? path.dirname(file) : undefined,
    fileBasename: file ? path.basename(file) : undefined,
    fileBasenameNoExtension: file ? path.basename(file, ext) : undefined,
    fileExtname: ext,
    workspaceFolder: folder?.uri.scheme === 'file' ? folder.uri.fsPath : undefined,
    workspaceFolderBasename: folder?.name,
    selectedText: ed && !ed.selection.isEmpty ? doc!.getText(ed.selection) : undefined,
    lineNumber: ed ? ed.selection.active.line + 1 : undefined,
    env: process.env,
  };
}

/**
 * Fill ${...} variables, asking for each ${input:...}. Returns undefined when the user cancels,
 * or when a variable has no value (for example ${file} with no file open).
 */
export async function fillTemplate(template: string, ask = true): Promise<string | undefined> {
  const inputs: Record<string, string> = {};
  if (ask) {
    for (const p of inputPrompts(template)) {
      const v = await vscode.window.showInputBox({ prompt: p, ignoreFocusOut: true });
      if (v === undefined) {
        return undefined;
      }
      inputs[p] = v;
    }
  }
  const r = substitute(template, varContext(), inputs);
  if (r.missing.length) {
    void vscode.window.showWarningMessage(`Geared: no value for ${r.missing.map((m) => '${' + m + '}').join(', ')} here.`);
    return undefined;
  }
  return r.text;
}

/** A terminal by name (created if missing), else the active one, else a new one. */
export function getTerminal(name?: string): vscode.Terminal {
  if (name) {
    const found = vscode.window.terminals.find((t) => t.name === name);
    return found ?? vscode.window.createTerminal({ name });
  }
  return vscode.window.activeTerminal ?? vscode.window.createTerminal();
}

export async function sendToTerminal(text: string, terminalName?: string): Promise<void> {
  const t = getTerminal(terminalName);
  t.show(false);
  t.sendText(text, true);
}

/** Stable id for this window's folders, used in when clauses of workspace-only shortcuts. */
export function workspaceId(): string | undefined {
  const ws = vscode.workspace.workspaceFile?.toString() ?? vscode.workspace.workspaceFolders?.map((f) => f.uri.toString()).sort().join('|');
  if (!ws) {
    return undefined;
  }
  return crypto.createHash('sha256').update(ws).digest('hex').slice(0, 12);
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function report(ctx: Ctx, what: string, e: unknown): void {
  const msg = errorText(e);
  ctx.log.appendLine(`[${new Date().toISOString()}] ${what}: ${msg}`);
  void vscode.window.showErrorMessage(`Geared: ${what}: ${msg}`);
}

/** Register a command whose errors are shown and logged instead of lost. */
export function command(ctx: Ctx, id: string, fn: (...args: any[]) => unknown): void {
  ctx.context.subscriptions.push(
    vscode.commands.registerCommand(id, async (...args: unknown[]) => {
      try {
        return await fn(...args);
      } catch (e) {
        report(ctx, id.replace(/^geared\./, ''), e);
        return undefined;
      }
    }),
  );
}

/** Free-plan limit check that offers Pro when the limit is reached. */
export async function allowCount(ctx: Ctx, count: number, limit: number, what: string): Promise<boolean> {
  if (ctx.license.withinLimit(count, limit)) {
    return true;
  }
  const choice = await vscode.window.showInformationMessage(
    `The free plan keeps ${limit} ${what}. Geared Pro ($1 a month or $12 a year) has no limit.`,
    'Get Pro',
    'I Already Sponsor',
  );
  if (choice === 'Get Pro') {
    await ctx.license.subscribe();
  } else if (choice === 'I Already Sponsor') {
    await ctx.license.activate();
  }
  return ctx.license.isPro();
}

export function nonce(): string {
  return crypto.randomBytes(16).toString('base64');
}
