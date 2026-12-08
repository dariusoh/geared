import { applyEdits, modify, parse } from 'jsonc-parser';
import * as vscode from 'vscode';
import { AuditResult, auditExtension, checkRules, GROUP_LABELS } from '../core/audit';
import { EXTENSION_ID_RE } from '../core/config';
import { FREE_LIMITS } from '../license/plan';
import { allowCount, cfg, command, Ctx, setUser, userValue } from './shared';

type Node = { kind: 'group'; group: AuditResult['group']; items: AuditResult[] } | { kind: 'ext'; audit: AuditResult } | { kind: 'rule'; label: string; detail: string; ids: string[] };

function installed(): vscode.Extension<unknown>[] {
  return vscode.extensions.all.filter((e) => !(e.packageJSON as { isBuiltin?: boolean }).isBuiltin);
}

export function audits(): AuditResult[] {
  return installed()
    .map((e) => auditExtension({ id: e.id, packageJSON: e.packageJSON as Record<string, unknown>, isActive: e.isActive }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- workspace rules ----------

async function readJson(uri: vscode.Uri): Promise<unknown> {
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return parse(Buffer.from(bytes).toString('utf8'), [], { allowTrailingComma: true });
  } catch {
    return undefined;
  }
}

export async function workspaceRules(ctx: Ctx): Promise<{ required: string[]; unwanted: string[] }> {
  const required = new Set<string>(ctx.ws.config?.extensions?.required ?? []);
  const unwanted = new Set<string>(ctx.ws.config?.extensions?.unwanted ?? []);
  for (const f of vscode.workspace.workspaceFolders ?? []) {
    const data = (await readJson(vscode.Uri.joinPath(f.uri, '.vscode', 'extensions.json'))) as { recommendations?: unknown; unwantedRecommendations?: unknown } | undefined;
    for (const id of Array.isArray(data?.recommendations) ? data!.recommendations : []) if (typeof id === 'string') required.add(id);
    for (const id of Array.isArray(data?.unwantedRecommendations) ? data!.unwantedRecommendations : []) if (typeof id === 'string') unwanted.add(id);
  }
  return { required: [...required], unwanted: [...unwanted] };
}

export async function checkWorkspaceExtensions(ctx: Ctx, quietWhenFine = false): Promise<void> {
  const rules = await workspaceRules(ctx);
  const all = installed();
  const r = checkRules(all.map((e) => e.id), all.filter((e) => e.isActive).map((e) => e.id), rules.required, rules.unwanted);
  if (!r.missing.length && !r.unwantedInstalled.length) {
    if (!quietWhenFine) {
      void vscode.window.showInformationMessage(
        rules.required.length || rules.unwanted.length
          ? 'Geared: this folder\'s extension rules are met.'
          : 'Geared: this folder has no extension rules. Right-click an extension in the Geared Extensions view to add one.',
      );
    }
    return;
  }
  if (r.missing.length) {
    const c = await vscode.window.showWarningMessage(
      `This folder needs ${r.missing.length} extension(s) you do not have: ${r.missing.join(', ')}`,
      'Install Them',
      'Not Now',
    );
    if (c === 'Install Them') await installIds(r.missing);
  }
  if (r.unwantedInstalled.length) {
    const c = await vscode.window.showWarningMessage(
      `This folder asks you not to use: ${r.unwantedInstalled.join(', ')}${r.unwantedRunning.length ? ` (${r.unwantedRunning.length} running now)` : ''}. ` +
        'VS Code lets you turn an extension off for one folder from its page: Disable (Workspace).',
      'Show Them',
      'Not Now',
    );
    if (c === 'Show Them') {
      await vscode.commands.executeCommand('workbench.extensions.search', r.unwantedInstalled.map((id) => `@id:${id}`).join(' '));
    }
  }
}

async function installIds(ids: string[]): Promise<void> {
  const bad = ids.filter((id) => !EXTENSION_ID_RE.test(id));
  const good = ids.filter((id) => EXTENSION_ID_RE.test(id) && !vscode.extensions.getExtension(id));
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Installing extensions', cancellable: false }, async (p) => {
    for (const [i, id] of good.entries()) {
      p.report({ message: `${id} (${i + 1} of ${good.length})`, increment: 100 / Math.max(1, good.length) });
      try {
        await vscode.commands.executeCommand('workbench.extensions.installExtension', id);
      } catch (e) {
        bad.push(`${id} (${e instanceof Error ? e.message : e})`);
      }
    }
  });
  if (bad.length) void vscode.window.showWarningMessage(`Geared: could not install ${bad.join(', ')}`);
}

export async function editExtensionsJson(id: string, field: 'recommendations' | 'unwantedRecommendations'): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) throw new Error('Open a folder first');
  const uri = vscode.Uri.joinPath(folder.uri, '.vscode', 'extensions.json');
  let text = '{\n}\n';
  try {
    text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
  } catch {
    /* new file */
  }
  const data = (parse(text, [], { allowTrailingComma: true }) ?? {}) as Record<string, unknown>;
  const other = field === 'recommendations' ? 'unwantedRecommendations' : 'recommendations';
  const fmt = { formattingOptions: { insertSpaces: true, tabSize: 4, eol: '\n' } };
  const list = Array.isArray(data[field]) ? (data[field] as string[]) : [];
  if (!list.some((x) => x.toLowerCase() === id.toLowerCase())) {
    text = applyEdits(text, modify(text, [field, -1], id, { ...fmt, isArrayInsertion: true }));
  }
  const otherList = Array.isArray(data[other]) ? (data[other] as string[]) : [];
  const j = otherList.findIndex((x) => x.toLowerCase() === id.toLowerCase());
  if (j >= 0) text = applyEdits(text, modify(text, [other, j], undefined, fmt));
  await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(folder.uri, '.vscode'));
  await vscode.workspace.fs.writeFile(uri, Buffer.from(text, 'utf8'));
  void vscode.window.showInformationMessage(
    `Geared: ${id} is now ${field === 'recommendations' ? 'recommended' : 'marked unwanted'} for this folder (.vscode/extensions.json).`,
  );
}

// ---------- details ----------

function detailsMarkdown(a: AuditResult): string {
  const yes = (b: boolean) => (b ? 'yes' : 'no');
  const rows: [string, string][] = [
    ['ID', `\`${a.id}\``],
    ['Version', a.version],
    ['Running now', yes(a.isActive)],
    ['Starts with every window', yes(a.startsAlways)],
    ['Starts on', a.startsOn.length ? a.startsOn.slice(0, 12).join(', ') + (a.startsOn.length > 12 ? ', …' : '') : 'nothing listed'],
    ['Runs code', yes(a.runsCode)],
    ['Commands', String(a.commands)],
    ['Keyboard shortcuts', String(a.keybindings)],
    ['Settings', String(a.settings)],
    ['Views', String(a.views)],
    ['Themes', String(a.themes)],
    ['Languages', String(a.languages)],
    ['In untrusted folders', a.untrusted],
    ['Runs where', a.kind.join(', ') || 'default'],
    ['Needs other extensions', a.dependencies.join(', ') || 'none'],
    ['Proposed (preview) APIs', a.proposedApis.join(', ') || 'none'],
  ];
  return [
    `# ${a.name}`,
    '',
    `Publisher: ${a.publisher}. Group in Geared: **${GROUP_LABELS[a.group]}**.`,
    '',
    ...rows.map(([k, v]) => `- **${k}:** ${v}`),
    '',
    ...(a.notes.length ? ['## Notes', '', ...a.notes.map((n) => `- ${n}`), ''] : []),
    '## What you can do',
    '',
    '- Turn it off for this folder only: open its page and pick **Disable (Workspace)**.',
    '- Keep it from starting with every window: disable it, then enable it only in the folders that need it.',
    '- Right-click it in the Geared Extensions view to recommend it or mark it unwanted for this folder.',
    '',
  ].join('\n');
}

async function extensionDetails(id: string): Promise<void> {
  const ext = vscode.extensions.getExtension(id);
  if (!ext) throw new Error(`${id} is not installed`);
  const a = auditExtension({ id: ext.id, packageJSON: ext.packageJSON as Record<string, unknown>, isActive: ext.isActive });
  const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: detailsMarkdown(a) });
  try {
    await vscode.commands.executeCommand('markdown.showPreview', doc.uri);
  } catch {
    await vscode.window.showTextDocument(doc, { preview: true });
  }
}

// ---------- tree ----------

class ExtensionsTree implements vscode.TreeDataProvider<Node> {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.emitter.event;
  constructor(private readonly ctx: Ctx) {}

  refresh(): void {
    this.emitter.fire();
  }

  async getChildren(node?: Node): Promise<Node[]> {
    if (node?.kind === 'group') return node.items.map((audit) => ({ kind: 'ext', audit }));
    if (node) return [];
    const list = audits();
    const groups: Node[] = (['startup', 'active', 'idle', 'themes'] as const)
      .map((g) => ({ kind: 'group' as const, group: g, items: list.filter((a) => a.group === g) }))
      .filter((g) => g.items.length);
    const rules = await workspaceRules(this.ctx);
    if (rules.required.length || rules.unwanted.length) {
      const r = checkRules(list.map((a) => a.id), list.filter((a) => a.isActive).map((a) => a.id), rules.required, rules.unwanted);
      groups.unshift({
        kind: 'rule',
        label: r.missing.length || r.unwantedInstalled.length ? 'This folder: rules not met' : 'This folder: rules met',
        detail: `${r.missing.length} missing, ${r.unwantedInstalled.length} unwanted installed`,
        ids: [...r.missing, ...r.unwantedInstalled],
      });
    }
    return groups;
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.kind === 'group') {
      const t = new vscode.TreeItem(GROUP_LABELS[node.group], node.group === 'themes' ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.Expanded);
      t.description = String(node.items.length);
      t.iconPath = new vscode.ThemeIcon({ startup: 'rocket', active: 'pulse', idle: 'clock', themes: 'symbol-color' }[node.group]);
      return t;
    }
    if (node.kind === 'rule') {
      const t = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
      t.description = node.detail;
      t.iconPath = new vscode.ThemeIcon(node.ids.length ? 'warning' : 'pass');
      t.command = { title: 'Check', command: 'geared.checkWorkspaceExtensions' };
      return t;
    }
    const a = node.audit;
    const t = new vscode.TreeItem(a.name, vscode.TreeItemCollapsibleState.None);
    t.id = `ext:${a.id}`;
    t.description = [a.isActive ? 'running' : '', a.keybindings ? `${a.keybindings} keys` : '', a.commands ? `${a.commands} cmds` : ''].filter(Boolean).join(' · ');
    t.tooltip = new vscode.MarkdownString(`**${a.name}** \`${a.id}\` ${a.version}\n\n${GROUP_LABELS[a.group]}${a.notes.length ? '\n\n' + a.notes.map((n) => `- ${n}`).join('\n') : ''}`);
    t.contextValue = 'gearedExtension';
    t.iconPath = new vscode.ThemeIcon(a.isActive ? 'circle-filled' : 'circle-outline');
    t.command = { title: 'Details', command: 'geared.extensionDetails', arguments: [node] };
    return t;
  }
}

const idOf = (arg: unknown): string | undefined => {
  if (typeof arg === 'string') return arg;
  const n = arg as Node | undefined;
  return n?.kind === 'ext' ? n.audit.id : undefined;
};

async function pickInstalled(placeHolder: string): Promise<string | undefined> {
  const pick = await vscode.window.showQuickPick(
    audits().map((a) => ({ label: a.name, description: a.id, id: a.id })),
    { placeHolder, matchOnDescription: true },
  );
  return pick?.id;
}

async function saveExtensionSet(ctx: Ctx): Promise<void> {
  const own = { ...(userValue<Record<string, string[]>>('extensionSets') ?? {}) };
  const picks = await vscode.window.showQuickPick(
    audits().map((a) => ({ label: a.name, description: a.id, id: a.id, picked: true })),
    { canPickMany: true, placeHolder: 'Extensions in this set (all installed ones are ticked)' },
  );
  if (!picks?.length) return;
  const name = (await vscode.window.showInputBox({ prompt: 'Name for this set', placeHolder: 'e.g. web, python, writing', ignoreFocusOut: true }))?.trim();
  if (!name) return;
  if (!own[name] && !(await allowCount(ctx, Object.keys(own).length + 1, FREE_LIMITS.extensionSets, 'extension sets'))) return;
  own[name] = picks.map((p) => p.id);
  await setUser('extensionSets', own);
  void vscode.window.showInformationMessage(`Geared: saved set "${name}" with ${picks.length} extensions. Install it on any machine with "Geared: Install Extension Set".`);
}

async function installExtensionSet(ctx: Ctx): Promise<void> {
  const sets = { ...cfg<Record<string, string[]>>('extensionSets', {}), ...(ctx.ws.config?.extensions?.sets ?? {}) };
  const names = Object.keys(sets);
  if (!names.length) {
    void vscode.window.showInformationMessage('Geared: no extension sets yet. Save one with "Geared: Save Extension Set".');
    return;
  }
  const pick = await vscode.window.showQuickPick(
    names.map((n) => {
      const missing = sets[n].filter((id) => !vscode.extensions.getExtension(id));
      return { label: n, description: `${sets[n].length} extensions, ${missing.length} not installed`, detail: missing.join(', ') || 'all installed', missing };
    }),
    { placeHolder: 'Install the missing extensions of a set' },
  );
  if (!pick) return;
  if (!(await allowCount(ctx, names.indexOf(pick.label) + 1, FREE_LIMITS.extensionSets, 'extension sets'))) return;
  if (!pick.missing.length) {
    void vscode.window.showInformationMessage(`Geared: every extension in "${pick.label}" is installed.`);
    return;
  }
  await installIds(pick.missing);
}

export function registerExtensions(ctx: Ctx): ExtensionsTree {
  const tree = new ExtensionsTree(ctx);
  ctx.context.subscriptions.push(
    vscode.window.createTreeView('geared.extensions', { treeDataProvider: tree, showCollapseAll: true }),
    vscode.extensions.onDidChange(() => tree.refresh()),
  );
  command(ctx, 'geared.checkWorkspaceExtensions', () => checkWorkspaceExtensions(ctx));
  command(ctx, 'geared.extensionDetails', async (arg?: unknown) => {
    const id = idOf(arg) ?? (await pickInstalled('Show what an extension adds and when it starts'));
    if (id) await extensionDetails(id);
  });
  command(ctx, 'geared.copyExtensionId', async (arg?: unknown) => {
    const id = idOf(arg);
    if (id) {
      await vscode.env.clipboard.writeText(id);
      void vscode.window.setStatusBarMessage(`Copied ${id}`, 2500);
    }
  });
  command(ctx, 'geared.recommendExtension', async (arg?: unknown) => {
    const id = idOf(arg) ?? (await pickInstalled('Recommend for this folder'));
    if (id) await editExtensionsJson(id, 'recommendations');
    tree.refresh();
  });
  command(ctx, 'geared.markUnwanted', async (arg?: unknown) => {
    const id = idOf(arg) ?? (await pickInstalled('Mark as unwanted in this folder'));
    if (id) await editExtensionsJson(id, 'unwantedRecommendations');
    tree.refresh();
  });
  command(ctx, 'geared.uninstallExtension', async (arg?: unknown) => {
    const id = idOf(arg);
    if (!id) return;
    const ok = await vscode.window.showWarningMessage(`Uninstall ${id}?`, { modal: true, detail: 'You can install it again from the Extensions view.' }, 'Uninstall');
    if (ok !== 'Uninstall') return;
    await vscode.commands.executeCommand('workbench.extensions.uninstallExtension', id);
    void vscode.window.showInformationMessage(`Geared: ${id} was uninstalled. Reload the window if it was running.`, 'Reload Window').then(
      (c) => c && vscode.commands.executeCommand('workbench.action.reloadWindow'),
    );
  });
  command(ctx, 'geared.saveExtensionSet', () => saveExtensionSet(ctx));
  command(ctx, 'geared.installExtensionSet', () => installExtensionSet(ctx));
  return tree;
}
