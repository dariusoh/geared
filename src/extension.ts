import * as vscode from 'vscode';
import { clearDefaultsCache } from './features/keybindingsFile';
import { registerExtensions } from './features/extensions';
import { registerFocusMouse } from './features/focusMouse';
import { registerLook } from './features/look';
import { registerPlan } from './features/plan';
import { command, Ctx } from './features/shared';
import { registerShortcuts } from './features/shortcuts';
import { registerStudio, studioKeys } from './features/studio';
import { openStartupLayout, registerTerminals } from './features/terminals';
import { registerViews } from './features/views';
import { registerWorkspace } from './features/workspace';
import { LicenseManager } from './license/manager';

export function activate(context: vscode.ExtensionContext): { ctx: Ctx } {
  const log = vscode.window.createOutputChannel('Geared');
  const license = new LicenseManager(context, log);
  const changed = new vscode.EventEmitter<void>();
  context.subscriptions.push(log, license, changed);
  const ctx: Ctx = { context, license, log, ws: {}, changed };

  registerLook(ctx, studioKeys);
  registerStudio(ctx);
  registerShortcuts(ctx);
  const buttons = registerTerminals(ctx);
  const extTree = registerExtensions(ctx);
  registerFocusMouse(ctx);
  const refreshViews = registerViews(ctx);
  const refreshPlan = registerPlan(ctx);
  const workspace = registerWorkspace(ctx);

  const redraw = () => {
    buttons.refresh();
    refreshViews();
    refreshPlan();
  };
  command(ctx, 'geared.activatePro', () => license.activate());
  command(ctx, 'geared.subscribe', () => license.subscribe());
  command(ctx, 'geared.refreshViews', () => {
    clearDefaultsCache();
    extTree.refresh();
    redraw();
  });

  context.subscriptions.push(
    changed.event(redraw),
    license.onDidChange(() => {
      redraw();
      extTree.refresh();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('geared') || e.affectsConfiguration('workbench.colorCustomizations')) redraw();
    }),
    vscode.extensions.onDidChange(() => clearDefaultsCache()),
  );

  redraw();
  license.start();
  openStartupLayout(ctx, vscode.workspace.getConfiguration('geared').get<string>('terminal.openOnStartup', ''));
  void workspace.check(false);
  log.appendLine(`Geared ${context.extension.packageJSON.version} started (${license.status().plan})`);
  return { ctx };
}

export function deactivate(): void {
  // Everything is disposed through context.subscriptions.
}
