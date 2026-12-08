import * as vscode from 'vscode';
import { planLabel } from '../license/entitlement';
import { cfg, command, Ctx } from './shared';

export function registerPlan(ctx: Ctx): () => void {
  const item = vscode.window.createStatusBarItem('geared.plan', vscode.StatusBarAlignment.Right, 90);
  item.name = 'Geared';
  item.command = 'geared.showPlan';
  ctx.context.subscriptions.push(item);

  const refresh = () => {
    const s = ctx.license.status();
    const short = s.plan === 'trial' ? `Trial ${s.trialDaysLeft}d` : s.pro ? 'Pro' : s.plan === 'grace' ? 'Pro (offline)' : 'Free';
    item.text = `$(gear) Geared ${short}`;
    item.tooltip = `${planLabel(s)}. Click for Geared actions and your plan.`;
    if (cfg('statusBar.showPlan', true)) item.show();
    else item.hide();
  };

  command(ctx, 'geared.showPlan', async () => {
    const s = ctx.license.status();
    const err = ctx.license.lastError();
    const picks: (vscode.QuickPickItem & { run?: () => unknown })[] = [
      { label: planLabel(s), kind: vscode.QuickPickItemKind.Separator },
      { label: '$(settings-gear) Open the Studio', run: () => vscode.commands.executeCommand('geared.openStudio') },
      { label: '$(list-tree) Show the Geared views', run: () => vscode.commands.executeCommand('workbench.view.extension.geared') },
      { label: 'Plan', kind: vscode.QuickPickItemKind.Separator },
      ...(s.pro && s.plan !== 'grace'
        ? []
        : [{ label: '$(star-full) Get Geared Pro', description: '$1 a month or $12 a year', run: () => ctx.license.subscribe() }]),
      {
        label: '$(verified) Check my sponsorship',
        description: s.login ? `signed in as ${s.login}` : 'signs in with GitHub',
        detail: err,
        run: () => ctx.license.activate(),
      },
      { label: '$(heart) Open the sponsor page', run: () => vscode.env.openExternal(vscode.Uri.parse(ctx.license.sponsorUrl())) },
      { label: '$(sign-out) Forget the saved check on this computer', run: () => ctx.license.forget() },
    ];
    const pick = await vscode.window.showQuickPick(picks, { placeHolder: 'Geared', matchOnDescription: true });
    await pick?.run?.();
  });

  refresh();
  return refresh;
}
