// Focus follows mouse for editor groups. VS Code tells extensions where the mouse is only through
// hover requests over editor text, so this works when the pointer rests on text, after editor.hover.delay.
import * as vscode from 'vscode';
import { focusTarget } from '../core/focus';
import { cfg, command, Ctx, setUser } from './shared';

export function registerFocusMouse(ctx: Ctx): void {
  let lastTypedAt = 0;
  let busy = false;

  ctx.context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document === vscode.window.activeTextEditor?.document && e.contentChanges.length) lastTypedAt = Date.now();
    }),
    vscode.languages.registerHoverProvider({ pattern: '**' }, {
      provideHover(document) {
        if (busy || !cfg('focusFollowsMouse.enabled', false) || !ctx.license.isPro()) return undefined;
        const active = vscode.window.activeTextEditor;
        const col = focusTarget({
          hoverUri: document.uri.toString(),
          activeUri: active?.document.uri.toString(),
          activeColumn: active?.viewColumn,
          visible: vscode.window.visibleTextEditors.map((e) => ({ uri: e.document.uri.toString(), viewColumn: e.viewColumn })),
          lastTypedAt,
          now: Date.now(),
          typingGuardMs: cfg('focusFollowsMouse.typingGuardMs', 1500),
        });
        if (col !== undefined) {
          busy = true;
          vscode.window.showTextDocument(document, { viewColumn: col, preserveFocus: false, preview: false }).then(
            () => (busy = false),
            () => (busy = false),
          );
        }
        return undefined;
      },
    }),
  );

  command(ctx, 'geared.toggleFocusFollowsMouse', async () => {
    const on = !cfg('focusFollowsMouse.enabled', false);
    if (on && !(await ctx.license.require('focusFollowsMouse'))) return;
    await setUser('focusFollowsMouse.enabled', on);
    void vscode.window.showInformationMessage(
      on
        ? `Geared: focus follows mouse is on. Rest the pointer on text in another editor group to focus it (after ${vscode.workspace.getConfiguration('editor').get('hover.delay', 300)} ms).`
        : 'Geared: focus follows mouse is off.',
    );
  });
}
