import * as vscode from 'vscode';
import { prettyKey } from '../core/keys';
import { describeStep, parseMacro } from '../core/macro';
import { planLabel } from '../license/entitlement';
import { addedBindings } from './shortcuts';
import { allMacros, allSnippets, allTerminalLayouts, cfg, Ctx } from './shared';

interface Item {
  label: string;
  description?: string;
  tooltip?: string;
  icon?: string;
  command?: vscode.Command;
  children?: Item[];
  contextValue?: string;
}

class SimpleTree implements vscode.TreeDataProvider<Item> {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.emitter.event;
  constructor(private readonly build: () => Item[]) {}
  refresh(): void {
    this.emitter.fire();
  }
  getChildren(item?: Item): Item[] {
    return item ? item.children ?? [] : this.build();
  }
  getTreeItem(item: Item): vscode.TreeItem {
    const t = new vscode.TreeItem(item.label, item.children ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None);
    t.description = item.description;
    t.tooltip = item.tooltip;
    t.iconPath = item.icon ? new vscode.ThemeIcon(item.icon) : undefined;
    t.command = item.command;
    t.contextValue = item.contextValue;
    return t;
  }
}

const cmd = (label: string, id: string, icon: string, description?: string, args?: unknown[]): Item => ({
  label,
  icon,
  description,
  command: { title: label, command: id, arguments: args },
});

function quickActions(ctx: Ctx): Item[] {
  const status = ctx.license.status();
  return [
    {
      label: 'Look',
      icon: 'paintcan',
      children: [
        cmd('Open the Studio', 'geared.openStudio', 'settings-gear', 'Ctrl+Alt+G S'),
        cmd('Apply a layout preset', 'geared.applyLayout', 'layout', 'Ctrl+Alt+G L'),
        cmd('Accent color', 'geared.setAccent', 'symbol-color'),
        cmd('Theme Forge', 'geared.forgeTheme', 'flame', status.pro ? undefined : 'Pro'),
        cmd('Undo last change', 'geared.undoChange', 'discard', 'Ctrl+Alt+G Z'),
      ],
    },
    {
      label: 'Shortcuts',
      icon: 'keyboard',
      children: [
        cmd('New macro', 'geared.newMacro', 'add'),
        cmd('Run a macro', 'geared.runMacro', 'play', 'Ctrl+Alt+G M'),
        cmd('Add a shortcut', 'geared.addShortcut', 'record-keys', 'Ctrl+Alt+G K'),
        cmd('Install a keymap', 'geared.installKeymap', 'extensions'),
        cmd(`Shortcut Coach (${cfg('coach.enabled', true) ? 'on' : 'off'})`, 'geared.coachTips', 'mortar-board'),
        cmd(`Focus follows mouse (${cfg('focusFollowsMouse.enabled', false) ? 'on' : 'off'})`, 'geared.toggleFocusFollowsMouse', 'target', status.pro ? undefined : 'Pro'),
      ],
    },
    {
      label: 'Terminal',
      icon: 'terminal',
      children: [
        cmd('Open a terminal layout', 'geared.openTerminalLayout', 'split-horizontal', 'Ctrl+Alt+G T'),
        cmd('Run a snippet', 'geared.sendSnippet', 'run', 'Ctrl+Alt+G N'),
        cmd('Open in external terminal', 'geared.openExternalTerminal', 'link-external', 'Ctrl+Alt+G X'),
        cmd('Add a status bar button', 'geared.addStatusButton', 'add'),
      ],
    },
    {
      label: 'Extensions',
      icon: 'extensions',
      children: [
        cmd('Check this folder', 'geared.checkWorkspaceExtensions', 'checklist'),
        cmd('Save an extension set', 'geared.saveExtensionSet', 'save'),
        cmd('Install an extension set', 'geared.installExtensionSet', 'cloud-download'),
      ],
    },
    {
      label: 'Share',
      icon: 'share',
      children: [
        cmd('Create .vscode/geared.json', 'geared.createWorkspaceConfig', 'new-file', status.pro ? undefined : 'Pro'),
        cmd('Apply .vscode/geared.json', 'geared.applyWorkspaceConfig', 'check'),
        cmd('Export my setup', 'geared.exportSetup', 'export', status.pro ? undefined : 'Pro'),
        cmd('Import a setup', 'geared.importSetup', 'cloud-download', status.pro ? undefined : 'Pro'),
      ],
    },
    cmd(planLabel(status), 'geared.showPlan', status.pro ? 'verified-filled' : 'star-empty'),
  ];
}

function shortcutsTree(ctx: Ctx): Item[] {
  const macros = allMacros(ctx);
  const wsMacros = new Set(Object.keys(ctx.ws.config?.shortcuts?.macros ?? {}));
  const added = addedBindings(ctx).filter((b) => !b.command.startsWith('-'));
  return [
    {
      label: 'Macros',
      icon: 'play',
      description: String(Object.keys(macros).length),
      children: Object.keys(macros).length
        ? Object.entries(macros).map(([name, raw]) => {
            const steps = parseMacro(raw).steps;
            return {
              label: name,
              icon: 'play-circle',
              description: `${steps.length} step${steps.length === 1 ? '' : 's'}${wsMacros.has(name) ? ' · this folder' : ''}`,
              tooltip: steps.map(describeStep).join('\n'),
              command: { title: 'Run', command: 'geared.runMacro', arguments: [name] },
            };
          })
        : [cmd('Make your first macro', 'geared.newMacro', 'add')],
    },
    {
      label: 'Shortcuts added by Geared',
      icon: 'keyboard',
      description: String(added.length),
      children: [
        ...added.map((b) => ({
          label: prettyKey(b.key),
          icon: 'record-keys',
          description: b.command === 'geared.runMacro' ? `macro ${String(b.args)}` : b.command,
          tooltip: b.when ? `when ${b.when}` : 'everywhere',
        })),
        cmd('Add a shortcut', 'geared.addShortcut', 'add'),
        ...(added.length ? [cmd('Remove shortcuts…', 'geared.removeShortcuts', 'trash')] : []),
      ],
    },
  ];
}

function terminalsTree(ctx: Ctx): Item[] {
  const layouts = allTerminalLayouts(ctx);
  const snippets = allSnippets(ctx);
  const ext = cfg<string>('terminal.external', 'auto');
  if (!Object.keys(layouts).length && !snippets.length) return [];
  return [
    {
      label: 'Layouts',
      icon: 'split-horizontal',
      description: String(Object.keys(layouts).length),
      children: Object.entries(layouts).map(([name, specs]) => ({
        label: name,
        icon: 'terminal',
        description: specs.map((s) => s.name ?? 'terminal').join(', '),
        command: { title: 'Open', command: 'geared.openTerminalLayout', arguments: [name] },
      })),
    },
    {
      label: 'Snippets',
      icon: 'run',
      description: String(snippets.length),
      children: snippets.map((s) => ({
        label: s.label,
        icon: 'chevron-right',
        description: s.command,
        command: { title: 'Run', command: 'geared.sendSnippet', arguments: [s] },
      })),
    },
    cmd(`External terminal: ${ext}`, 'geared.chooseExternalTerminal', 'link-external'),
  ];
}

export function registerViews(ctx: Ctx): () => void {
  const trees = [
    ['geared.actions', new SimpleTree(() => quickActions(ctx))],
    ['geared.shortcuts', new SimpleTree(() => shortcutsTree(ctx))],
    ['geared.terminals', new SimpleTree(() => terminalsTree(ctx))],
  ] as const;
  for (const [id, tree] of trees) {
    ctx.context.subscriptions.push(vscode.window.createTreeView(id, { treeDataProvider: tree }));
  }
  return () => trees.forEach(([, t]) => t.refresh());
}
