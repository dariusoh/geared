import * as vscode from 'vscode';
import { accentColors, forgePalette, parseHex, SWATCHES } from '../core/colors';
import { BUILTIN_PRESETS } from '../core/presets';
import { FREE_LIMITS } from '../license/plan';
import { allowCount, cfg, command, Ctx, setUser, userValue, workspaceId } from './shared';

export type Scope = 'global' | 'workspace';

interface Saved {
  had: boolean;
  value?: unknown;
}

interface Snapshot {
  label: string;
  at: number;
  scope: Scope;
  workspace?: string;
  values: Record<string, Saved>;
}

const UNDO_KEY = 'geared.undo.v1';
const UNDO_MAX = 30;
const COLORS = 'workbench.colorCustomizations';

export const target = (s: Scope) => (s === 'global' ? vscode.ConfigurationTarget.Global : vscode.ConfigurationTarget.Workspace);

function current(key: string, scope: Scope): unknown {
  const ins = vscode.workspace.getConfiguration().inspect(key);
  return scope === 'global' ? ins?.globalValue : ins?.workspaceValue;
}

/** True when the running VS Code knows the setting. */
export function knownSetting(key: string): boolean {
  return vscode.workspace.getConfiguration().inspect(key)?.defaultValue !== undefined;
}

function pushUndo(ctx: Ctx, snap: Snapshot): void {
  const stack = ctx.context.globalState.get<Snapshot[]>(UNDO_KEY, []);
  stack.push(snap);
  void ctx.context.globalState.update(UNDO_KEY, stack.slice(-UNDO_MAX));
}

/**
 * Write settings with one undo step. Settings this VS Code does not know are skipped and returned.
 */
export async function applySettings(ctx: Ctx, settings: Record<string, unknown>, scope: Scope, label: string): Promise<string[]> {
  if (scope === 'workspace' && !vscode.workspace.workspaceFolders?.length) {
    throw new Error('Open a folder to change workspace settings');
  }
  const skipped: string[] = [];
  const values: Record<string, Saved> = {};
  for (const key of Object.keys(settings)) {
    if (!knownSetting(key)) {
      skipped.push(key);
      continue;
    }
    const cur = current(key, scope);
    values[key] = cur === undefined ? { had: false } : { had: true, value: cur };
  }
  if (!Object.keys(values).length) {
    return skipped;
  }
  pushUndo(ctx, { label, at: Date.now(), scope, workspace: scope === 'workspace' ? workspaceId() : undefined, values });
  const conf = vscode.workspace.getConfiguration();
  for (const key of Object.keys(values)) {
    await conf.update(key, settings[key], target(scope));
  }
  ctx.log.appendLine(`${label}: ${Object.keys(values).length} setting(s) in ${scope} settings`);
  return skipped;
}

export async function undo(ctx: Ctx): Promise<string | undefined> {
  const stack = ctx.context.globalState.get<Snapshot[]>(UNDO_KEY, []);
  const here = workspaceId();
  const i = stack.map((s) => s.scope === 'global' || s.workspace === here).lastIndexOf(true);
  if (i < 0) {
    void vscode.window.showInformationMessage('Geared: nothing to undo.');
    return undefined;
  }
  const snap = stack[i];
  const conf = vscode.workspace.getConfiguration();
  for (const [key, saved] of Object.entries(snap.values)) {
    await conf.update(key, saved.had ? saved.value : undefined, target(snap.scope));
  }
  stack.splice(i, 1);
  await ctx.context.globalState.update(UNDO_KEY, stack);
  void vscode.window.showInformationMessage(`Geared: undid "${snap.label}".`);
  return snap.label;
}

export function undoCount(ctx: Ctx): number {
  const here = workspaceId();
  return ctx.context.globalState.get<Snapshot[]>(UNDO_KEY, []).filter((s) => s.scope === 'global' || s.workspace === here).length;
}

export function userLayouts(): Record<string, Record<string, unknown>> {
  return cfg<Record<string, Record<string, unknown>>>('layouts', {});
}

export function allLayouts(ctx: Ctx): { name: string; detail: string; settings: Record<string, unknown>; own: boolean }[] {
  const own = { ...userLayouts(), ...(ctx.ws.config?.gui?.layouts ?? {}) };
  return [
    ...BUILTIN_PRESETS.map((p) => ({ ...p, own: false })),
    ...Object.entries(own).map(([name, settings]) => ({ name, detail: `${Object.keys(settings).length} settings`, settings, own: true })),
  ];
}

export async function applyLayoutByName(ctx: Ctx, name: string, scope: Scope): Promise<void> {
  const all = allLayouts(ctx);
  const layout = all.find((l) => l.name === name);
  if (!layout) {
    throw new Error(`No layout named "${name}"`);
  }
  if (layout.own) {
    const ownNames = all.filter((l) => l.own).map((l) => l.name);
    if (!(await allowCount(ctx, ownNames.indexOf(name) + 1, FREE_LIMITS.layouts, 'saved layouts'))) {
      return;
    }
  }
  const skipped = await applySettings(ctx, layout.settings, scope, `Layout ${name}`);
  const note = skipped.length ? ` (${skipped.length} setting(s) this VS Code does not have were skipped)` : '';
  void vscode.window.showInformationMessage(`Geared: applied "${name}"${note}.`, 'Undo').then((c) => {
    if (c === 'Undo') {
      void undo(ctx);
    }
  });
}

async function pickScope(): Promise<Scope | undefined> {
  if (!vscode.workspace.workspaceFolders?.length) {
    return 'global';
  }
  const pick = await vscode.window.showQuickPick(
    [
      { label: 'Everywhere', description: 'your user settings', scope: 'global' as Scope },
      { label: 'Only this folder', description: '.vscode/settings.json', scope: 'workspace' as Scope },
    ],
    { placeHolder: 'Where should this apply?' },
  );
  return pick?.scope;
}

/** The setting keys a saved layout captures: everything the Studio can change. */
export async function saveLayoutFromCurrent(ctx: Ctx, keys: string[]): Promise<void> {
  const name = await vscode.window.showInputBox({ prompt: 'Name for this layout', placeHolder: 'e.g. Reading', ignoreFocusOut: true });
  if (!name?.trim()) {
    return;
  }
  const layouts = { ...(userValue<Record<string, Record<string, unknown>>>('layouts') ?? {}) };
  if (!layouts[name] && !(await allowCount(ctx, Object.keys(layouts).length + 1, FREE_LIMITS.layouts, 'saved layouts'))) {
    return;
  }
  const conf = vscode.workspace.getConfiguration();
  const settings: Record<string, unknown> = {};
  for (const k of keys) {
    const ins = conf.inspect(k);
    const v = ins?.workspaceValue ?? ins?.globalValue;
    if (v !== undefined) {
      settings[k] = v;
    }
  }
  if (!Object.keys(settings).length) {
    void vscode.window.showInformationMessage('Geared: you have not changed any look settings yet, so there is nothing to save.');
    return;
  }
  layouts[name.trim()] = settings;
  await setUser('layouts', layouts);
  void vscode.window.showInformationMessage(`Geared: saved layout "${name.trim()}" with ${Object.keys(settings).length} settings.`);
}

/** Merge colors into workbench.colorCustomizations, remembering what was there before for Clear. */
async function setColors(ctx: Ctx, colors: Record<string, string>, scope: Scope, prevKey: string, label: string): Promise<void> {
  const store = scope === 'global' ? ctx.context.globalState : ctx.context.workspaceState;
  const before = (current(COLORS, scope) as Record<string, unknown> | undefined) ?? {};
  if (!store.get(prevKey)) {
    const prev: Record<string, Saved> = {};
    for (const k of Object.keys(colors)) {
      prev[k] = k in before ? { had: true, value: before[k] } : { had: false };
    }
    await store.update(prevKey, prev);
  }
  await applySettings(ctx, { [COLORS]: { ...before, ...colors } }, scope, label);
}

async function clearColors(ctx: Ctx, scope: Scope, prevKey: string, label: string): Promise<boolean> {
  const store = scope === 'global' ? ctx.context.globalState : ctx.context.workspaceState;
  const prev = store.get<Record<string, Saved>>(prevKey);
  if (!prev) {
    return false;
  }
  const now = { ...((current(COLORS, scope) as Record<string, unknown> | undefined) ?? {}) };
  for (const [k, s] of Object.entries(prev)) {
    if (s.had) now[k] = s.value;
    else delete now[k];
  }
  await applySettings(ctx, { [COLORS]: Object.keys(now).length ? now : undefined }, scope, label);
  await store.update(prevKey, undefined);
  return true;
}

export async function setAccent(ctx: Ctx, hex: string, scope: Scope): Promise<void> {
  if (!parseHex(hex)) {
    throw new Error(`"${hex}" is not a color like #0a7ea4`);
  }
  await setColors(ctx, accentColors(hex), scope, 'geared.accentPrev', `Accent ${hex}`);
}

export async function clearAccent(ctx: Ctx, scope: Scope): Promise<boolean> {
  return clearColors(ctx, scope, 'geared.accentPrev', 'Clear accent');
}

export async function forgeTheme(ctx: Ctx, bg: string, fg: string, accent: string, scope: Scope): Promise<void> {
  if (!(await ctx.license.require('themeForge'))) {
    return;
  }
  for (const c of [bg, fg, accent]) {
    if (!parseHex(c)) throw new Error(`"${c}" is not a color like #1e1e2e`);
  }
  await setColors(ctx, forgePalette(bg, fg, accent), scope, 'geared.forgePrev', 'Theme Forge');
}

export async function clearForge(ctx: Ctx, scope: Scope): Promise<boolean> {
  return clearColors(ctx, scope, 'geared.forgePrev', 'Clear Theme Forge');
}

async function askColor(prompt: string, value: string): Promise<string | undefined> {
  return vscode.window.showInputBox({
    prompt,
    value,
    ignoreFocusOut: true,
    validateInput: (v) => (parseHex(v) ? undefined : 'A hex color such as #0a7ea4'),
  });
}

export function registerLook(ctx: Ctx, studioKeys: () => string[]): void {
  command(ctx, 'geared.applyLayout', async (name?: string) => {
    let chosen = typeof name === 'string' ? name : undefined;
    if (!chosen) {
      const pick = await vscode.window.showQuickPick(
        allLayouts(ctx).map((l) => ({ label: l.name, description: l.own ? 'yours' : 'built in', detail: l.detail })),
        { placeHolder: 'Apply a layout preset (Undo: Ctrl+Alt+G Z)', matchOnDetail: true },
      );
      chosen = pick?.label;
    }
    if (!chosen) return;
    const scope = await pickScope();
    if (scope) await applyLayoutByName(ctx, chosen, scope);
  });

  command(ctx, 'geared.saveLayout', () => saveLayoutFromCurrent(ctx, studioKeys()));
  command(ctx, 'geared.undoChange', () => undo(ctx));

  command(ctx, 'geared.setAccent', async (hex?: string) => {
    let color = typeof hex === 'string' ? hex : undefined;
    if (!color) {
      const pick = await vscode.window.showQuickPick(
        [...SWATCHES.map((s) => ({ label: s.label, description: s.hex })), { label: 'Custom…', description: '' }],
        { placeHolder: 'Accent color for bars, badges, buttons and focus rings' },
      );
      if (!pick) return;
      color = pick.description || (await askColor('Accent color', '#0a7ea4'));
    }
    if (!color) return;
    const scope = await pickScope();
    if (scope) await setAccent(ctx, color, scope);
  });

  command(ctx, 'geared.clearAccent', async () => {
    const scope = await pickScope();
    if (scope && !(await clearAccent(ctx, scope))) {
      void vscode.window.showInformationMessage('Geared: no accent color set there.');
    }
  });

  command(ctx, 'geared.forgeTheme', async () => {
    if (!(await ctx.license.require('themeForge'))) return;
    const bg = await askColor('Background color', '#1b1f2a');
    if (!bg) return;
    const fg = await askColor('Text color', '#e6e9ef');
    if (!fg) return;
    const accent = await askColor('Accent color', '#5b9cf6');
    if (!accent) return;
    const scope = await pickScope();
    if (scope) await forgeTheme(ctx, bg, fg, accent, scope);
  });

  command(ctx, 'geared.clearForgedTheme', async () => {
    const scope = await pickScope();
    if (scope && !(await clearForge(ctx, scope))) {
      void vscode.window.showInformationMessage('Geared: no forged theme there.');
    }
  });
}
