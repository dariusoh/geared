import * as vscode from 'vscode';
import { CATALOG, CatalogItem, coerce } from '../core/catalog';
import { SWATCHES } from '../core/colors';
import { planLabel } from '../license/entitlement';
import { allLayouts, applyLayoutByName, applySettings, clearAccent, clearForge, forgeTheme, knownSetting, saveLayoutFromCurrent, Scope, setAccent, undo, undoCount } from './look';
import { command, Ctx, nonce, report } from './shared';

/** Commands the Studio page may run. Nothing else is accepted from the page. */
const PAGE_COMMANDS = new Set([
  'geared.newMacro',
  'geared.addShortcut',
  'geared.installKeymap',
  'geared.coachTips',
  'geared.openTerminalLayout',
  'geared.saveTerminalLayout',
  'geared.addSnippet',
  'geared.chooseExternalTerminal',
  'geared.addStatusButton',
  'geared.checkWorkspaceExtensions',
  'geared.saveExtensionSet',
  'geared.installExtensionSet',
  'geared.createWorkspaceConfig',
  'geared.exportSetup',
  'geared.importSetup',
  'geared.toggleFocusFollowsMouse',
  'geared.showPlan',
  'geared.subscribe',
  'geared.activatePro',
  'workbench.view.extension.geared',
]);

export function studioKeys(): string[] {
  return CATALOG.flatMap((s) => s.items.map((i) => i.key));
}

const findItem = (key: string): CatalogItem | undefined => CATALOG.flatMap((s) => s.items).find((i) => i.key === key);

class Studio {
  static current: Studio | undefined;
  private scope: Scope = 'global';
  private readonly disposables: vscode.Disposable[] = [];

  private constructor(private readonly ctx: Ctx, private readonly panel: vscode.WebviewPanel) {
    panel.webview.html = this.html();
    this.disposables.push(
      panel.onDidDispose(() => this.dispose()),
      panel.webview.onDidReceiveMessage((m) => void this.onMessage(m)),
      vscode.workspace.onDidChangeConfiguration(() => this.post()),
      ctx.changed.event(() => this.post()),
    );
  }

  static show(ctx: Ctx): void {
    if (Studio.current) {
      Studio.current.panel.reveal();
      return;
    }
    const media = vscode.Uri.joinPath(ctx.context.extensionUri, 'media');
    const panel = vscode.window.createWebviewPanel('geared.studio', 'Geared Studio', vscode.ViewColumn.Active, {
      enableScripts: true,
      localResourceRoots: [media],
      retainContextWhenHidden: false,
    });
    panel.iconPath = vscode.Uri.joinPath(media, 'gear.svg');
    Studio.current = new Studio(ctx, panel);
  }

  private html(): string {
    const w = this.panel.webview;
    const media = vscode.Uri.joinPath(this.ctx.context.extensionUri, 'media');
    const js = w.asWebviewUri(vscode.Uri.joinPath(media, 'studio.js'));
    const css = w.asWebviewUri(vscode.Uri.joinPath(media, 'studio.css'));
    const n = nonce();
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${w.cspSource} data:; style-src ${w.cspSource}; script-src 'nonce-${n}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${css}">
<title>Geared Studio</title>
</head>
<body>
<div id="app" aria-live="polite">Loading…</div>
<script nonce="${n}" src="${js}"></script>
</body>
</html>`;
  }

  private state() {
    const conf = vscode.workspace.getConfiguration();
    const sections = CATALOG.map((s) => ({
      id: s.id,
      title: s.title,
      intro: s.intro,
      items: s.items
        .filter((i) => knownSetting(i.key))
        .map((i) => {
          const ins = conf.inspect(i.key)!;
          const here = this.scope === 'global' ? ins.globalValue : ins.workspaceValue;
          return {
            ...i,
            value: conf.get(i.key),
            defaultValue: ins.defaultValue,
            setHere: here !== undefined,
          };
        }),
    })).filter((s) => s.items.length);
    const status = this.ctx.license.status();
    return {
      type: 'state',
      scope: this.scope,
      hasFolder: !!vscode.workspace.workspaceFolders?.length,
      sections,
      layouts: allLayouts(this.ctx).map((l) => ({ name: l.name, detail: l.detail, own: l.own })),
      swatches: SWATCHES,
      undoCount: undoCount(this.ctx),
      plan: { label: planLabel(status), pro: status.pro },
      platform: process.platform,
    };
  }

  private post(): void {
    void this.panel.webview.postMessage(this.state());
  }

  private async onMessage(m: any): Promise<void> {
    if (!m || typeof m.type !== 'string') return;
    try {
      switch (m.type) {
        case 'ready':
          break;
        case 'scope':
          this.scope = m.scope === 'workspace' && vscode.workspace.workspaceFolders?.length ? 'workspace' : 'global';
          break;
        case 'set': {
          const item = findItem(String(m.key));
          if (!item) return;
          const ins = vscode.workspace.getConfiguration().inspect(item.key);
          await applySettings(this.ctx, { [item.key]: coerce(item, m.value, ins?.defaultValue) }, this.scope, item.label);
          break;
        }
        case 'reset': {
          const item = findItem(String(m.key));
          if (!item) return;
          await applySettings(this.ctx, { [item.key]: undefined }, this.scope, `Reset ${item.label}`);
          break;
        }
        case 'layout':
          await applyLayoutByName(this.ctx, String(m.name), this.scope);
          break;
        case 'saveLayout':
          await saveLayoutFromCurrent(this.ctx, studioKeys());
          break;
        case 'accent':
          await setAccent(this.ctx, String(m.hex), this.scope);
          break;
        case 'clearAccent':
          await clearAccent(this.ctx, this.scope);
          break;
        case 'forge':
          await forgeTheme(this.ctx, String(m.bg), String(m.fg), String(m.accent), this.scope);
          break;
        case 'clearForge':
          await clearForge(this.ctx, this.scope);
          break;
        case 'undo':
          await undo(this.ctx);
          break;
        case 'run':
          if (PAGE_COMMANDS.has(String(m.command))) {
            await vscode.commands.executeCommand(String(m.command));
          }
          break;
        default:
          return;
      }
    } catch (e) {
      report(this.ctx, 'Studio', e);
    }
    this.post();
  }

  private dispose(): void {
    Studio.current = undefined;
    this.disposables.forEach((d) => d.dispose());
  }
}

export function registerStudio(ctx: Ctx): void {
  command(ctx, 'geared.openStudio', () => Studio.show(ctx));
}
