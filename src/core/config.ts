// The Geared config file (.vscode/geared.json and exported *.geared.json): types, checks, merging.
// Its four sections follow the four things people asked for: gui, shortcuts, terminal, extensions.

import { describeStep, parseMacro } from './macro';
import { BUILTIN_PRESETS } from './presets';

export interface TerminalSpec {
  name?: string;
  cwd?: string;
  command?: string;
  shellPath?: string;
  shellArgs?: string[] | string;
  env?: Record<string, string>;
  color?: string;
  icon?: string;
  split?: boolean;
  location?: 'panel' | 'editor';
}

export interface Snippet {
  label: string;
  command: string;
  terminal?: string;
}

export interface StatusButton {
  text: string;
  tooltip?: string;
  command?: string;
  args?: unknown;
  macro?: string;
  terminal?: string;
  color?: string;
  alignment?: 'left' | 'right';
  priority?: number;
}

export interface ShortcutSpec {
  key: string;
  mac?: string;
  linux?: string;
  win?: string;
  command?: string;
  macro?: string;
  args?: unknown;
  when?: string;
}

export interface GearedConfig {
  gui?: {
    preset?: string;
    accent?: string;
    settings?: Record<string, unknown>;
    layouts?: Record<string, Record<string, unknown>>;
    statusButtons?: StatusButton[];
  };
  shortcuts?: {
    macros?: Record<string, unknown[]>;
    keys?: ShortcutSpec[];
  };
  terminal?: {
    layouts?: Record<string, TerminalSpec[]>;
    snippets?: Snippet[];
    openOnStartup?: string;
  };
  extensions?: {
    required?: string[];
    unwanted?: string[];
    sets?: Record<string, string[]>;
  };
}

export const EXTENSION_ID_RE = /^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-_]*$/i;

// Settings a config file may change. A downloaded project must not be able to point VS Code at a
// program to run, so keys naming paths, shells, commands, environments or profiles are refused.
const LOOK_PREFIXES = [
  'editor.',
  'workbench.',
  'window.',
  'breadcrumbs.',
  'explorer.',
  'outline.',
  'problems.',
  'scm.',
  'zenMode.',
  'diffEditor.',
  'terminal.integrated.',
  'debug.console',
  'debug.toolBarLocation',
  'markdown.preview.',
  'chat.editor.',
];
const RISKY_WORDS =
  /(path|exec|command|shell|env|args|profile|interpreter|executable|binary|program|script|automation|task|browser|server|url|cwd|location\.|trust|proxy|http|update|telemetry|extensions?\.)/i;

// Settings that change what VS Code does to files or what it warns about, not how it looks: a shared
// file must not turn off the trash, a delete confirmation, a paste warning or Unicode highlighting.
const BEHAVIOUR_WORDS =
  /(confirm|trash|delete|exclude|save|readonly|associations|watcher|hotexit|unicodehighlight|warning|paste|links?\b|allowed|security)/i;

// Pure look settings whose names happen to contain one of the words above.
const SAFE_DESPITE_WORDS = new Set([
  'workbench.colorCustomizations',
  'editor.tokenColorCustomizations',
  'window.commandCenter',
]);

export function isSafeLookSetting(key: string): boolean {
  if (!LOOK_PREFIXES.some((p) => key.startsWith(p))) {
    return false;
  }
  if (SAFE_DESPITE_WORDS.has(key)) {
    return true;
  }
  return !RISKY_WORDS.test(key) && !BEHAVIOUR_WORDS.test(key);
}

export function filterLookSettings(settings: Record<string, unknown>): {
  safe: Record<string, unknown>;
  refused: string[];
} {
  const safe: Record<string, unknown> = {};
  const refused: string[] = [];
  for (const [k, v] of Object.entries(settings)) {
    if (isSafeLookSetting(k)) {
      safe[k] = v;
    } else {
      refused.push(k);
    }
  }
  return { safe, refused };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

function strList(v: unknown, where: string, problems: string[], check?: (s: string) => boolean): string[] | undefined {
  if (v === undefined) {
    return undefined;
  }
  if (!Array.isArray(v)) {
    problems.push(`${where} should be a list`);
    return undefined;
  }
  const out: string[] = [];
  for (const s of v) {
    if (!isStr(s) || (check && !check(s))) {
      problems.push(`${where}: "${String(s)}" is not valid`);
    } else {
      out.push(s);
    }
  }
  return out;
}

function terminalSpec(v: unknown, where: string, problems: string[]): TerminalSpec | undefined {
  if (!isObj(v)) {
    problems.push(`${where} should be an object`);
    return undefined;
  }
  const t: TerminalSpec = {};
  if (isStr(v.name)) t.name = v.name;
  if (isStr(v.cwd)) t.cwd = v.cwd;
  if (isStr(v.command)) t.command = v.command;
  if (isStr(v.shellPath)) t.shellPath = v.shellPath;
  if (isStr(v.shellArgs) || (Array.isArray(v.shellArgs) && v.shellArgs.every(isStr))) t.shellArgs = v.shellArgs as string[] | string;
  if (isObj(v.env)) {
    t.env = {};
    for (const [k, val] of Object.entries(v.env)) {
      if (isStr(val)) t.env[k] = val;
    }
  }
  if (isStr(v.color)) t.color = v.color;
  if (isStr(v.icon)) t.icon = v.icon;
  if (typeof v.split === 'boolean') t.split = v.split;
  if (v.location === 'panel' || v.location === 'editor') t.location = v.location;
  return t;
}

function buttons(v: unknown, where: string, problems: string[]): StatusButton[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) {
    problems.push(`${where} should be a list`);
    return undefined;
  }
  const out: StatusButton[] = [];
  v.forEach((b, i) => {
    if (!isObj(b) || !isStr(b.text) || !(isStr(b.command) || isStr(b.macro) || isStr(b.terminal))) {
      problems.push(`${where}[${i}] needs "text" and one of "command", "macro" or "terminal"`);
      return;
    }
    out.push({
      text: b.text,
      tooltip: isStr(b.tooltip) ? b.tooltip : undefined,
      command: isStr(b.command) ? b.command : undefined,
      args: b.args,
      macro: isStr(b.macro) ? b.macro : undefined,
      terminal: isStr(b.terminal) ? b.terminal : undefined,
      color: isStr(b.color) ? b.color : undefined,
      alignment: b.alignment === 'right' ? 'right' : 'left',
      priority: typeof b.priority === 'number' ? b.priority : undefined,
    });
  });
  return out;
}

/** Check a parsed config file. Unknown keys are ignored; bad entries are dropped and reported. */
export function normalizeConfig(raw: unknown): { config: GearedConfig; problems: string[] } {
  const problems: string[] = [];
  const config: GearedConfig = {};
  if (!isObj(raw)) {
    return { config, problems: ['The file should hold one JSON object'] };
  }
  if (raw.gui !== undefined) {
    if (!isObj(raw.gui)) {
      problems.push('"gui" should be an object');
    } else {
      const g = raw.gui;
      config.gui = {};
      if (isStr(g.preset)) config.gui.preset = g.preset;
      if (isStr(g.accent)) config.gui.accent = g.accent;
      if (isObj(g.settings)) config.gui.settings = { ...g.settings };
      else if (g.settings !== undefined) problems.push('"gui.settings" should be an object');
      if (isObj(g.layouts)) {
        config.gui.layouts = {};
        for (const [name, val] of Object.entries(g.layouts)) {
          if (isObj(val)) config.gui.layouts[name] = { ...val };
          else problems.push(`gui.layouts.${name} should be an object of settings`);
        }
      }
      config.gui.statusButtons = buttons(g.statusButtons, 'gui.statusButtons', problems);
    }
  }
  if (raw.shortcuts !== undefined) {
    if (!isObj(raw.shortcuts)) {
      problems.push('"shortcuts" should be an object');
    } else {
      const s = raw.shortcuts;
      config.shortcuts = {};
      if (isObj(s.macros)) {
        config.shortcuts.macros = {};
        for (const [name, steps] of Object.entries(s.macros)) {
          if (Array.isArray(steps)) config.shortcuts.macros[name] = steps;
          else problems.push(`shortcuts.macros.${name} should be a list of steps`);
        }
      }
      if (Array.isArray(s.keys)) {
        config.shortcuts.keys = [];
        s.keys.forEach((k, i) => {
          if (!isObj(k) || !isStr(k.key) || !(isStr(k.command) || isStr(k.macro))) {
            problems.push(`shortcuts.keys[${i}] needs "key" and "command" or "macro"`);
            return;
          }
          config.shortcuts!.keys!.push({
            key: k.key,
            mac: isStr(k.mac) ? k.mac : undefined,
            linux: isStr(k.linux) ? k.linux : undefined,
            win: isStr(k.win) ? k.win : undefined,
            command: isStr(k.command) ? k.command : undefined,
            macro: isStr(k.macro) ? k.macro : undefined,
            args: k.args,
            when: isStr(k.when) ? k.when : undefined,
          });
        });
      }
    }
  }
  if (raw.terminal !== undefined) {
    if (!isObj(raw.terminal)) {
      problems.push('"terminal" should be an object');
    } else {
      const t = raw.terminal;
      config.terminal = {};
      if (isObj(t.layouts)) {
        config.terminal.layouts = {};
        for (const [name, list] of Object.entries(t.layouts)) {
          if (!Array.isArray(list)) {
            problems.push(`terminal.layouts.${name} should be a list of terminals`);
            continue;
          }
          config.terminal.layouts[name] = list
            .map((x, i) => terminalSpec(x, `terminal.layouts.${name}[${i}]`, problems))
            .filter((x): x is TerminalSpec => !!x);
        }
      }
      if (Array.isArray(t.snippets)) {
        config.terminal.snippets = [];
        t.snippets.forEach((sn, i) => {
          if (isObj(sn) && isStr(sn.label) && isStr(sn.command)) {
            config.terminal!.snippets!.push({
              label: sn.label,
              command: sn.command,
              terminal: isStr(sn.terminal) ? sn.terminal : undefined,
            });
          } else {
            problems.push(`terminal.snippets[${i}] needs "label" and "command"`);
          }
        });
      }
      if (isStr(t.openOnStartup)) config.terminal.openOnStartup = t.openOnStartup;
    }
  }
  if (raw.extensions !== undefined) {
    if (!isObj(raw.extensions)) {
      problems.push('"extensions" should be an object');
    } else {
      const e = raw.extensions;
      const idOk = (s: string) => EXTENSION_ID_RE.test(s);
      config.extensions = {
        required: strList(e.required, 'extensions.required', problems, idOk),
        unwanted: strList(e.unwanted, 'extensions.unwanted', problems, idOk),
      };
      if (isObj(e.sets)) {
        config.extensions.sets = {};
        for (const [name, list] of Object.entries(e.sets)) {
          const l = strList(list, `extensions.sets.${name}`, problems, idOk);
          if (l) config.extensions.sets[name] = l;
        }
      }
    }
  }
  return { config, problems };
}

/** Named collections: entries in `over` replace same-named entries in `base`. */
export function mergeNamed<T>(base: Record<string, T> | undefined, over: Record<string, T> | undefined): Record<string, T> {
  return { ...(base ?? {}), ...(over ?? {}) };
}

/** Lists keyed by a label: `over` items replace items with the same key; new ones are added at the end. */
export function mergeByKey<T>(base: T[] | undefined, over: T[] | undefined, key: (t: T) => string): T[] {
  const out = [...(base ?? [])];
  for (const item of over ?? []) {
    const i = out.findIndex((b) => key(b) === key(item));
    if (i >= 0) out[i] = item;
    else out.push(item);
  }
  return out;
}

/** What applying a config would do, as plain lines for a confirmation prompt. */
export function describeConfig(c: GearedConfig): string[] {
  const lines: string[] = [];
  if (c.gui?.preset) lines.push(`Apply layout preset "${c.gui.preset}"`);
  if (c.gui?.accent) lines.push(`Set accent color ${c.gui.accent}`);
  const n = Object.keys(c.gui?.settings ?? {}).length;
  if (n) lines.push(`Change ${n} look setting${n === 1 ? '' : 's'} for this workspace`);
  if (c.gui?.statusButtons?.length) lines.push(`Add ${c.gui.statusButtons.length} status bar button(s)`);
  const m = Object.keys(c.shortcuts?.macros ?? {}).length;
  if (m) lines.push(`Make ${m} macro(s) available`);
  if (c.shortcuts?.keys?.length) lines.push(`Add ${c.shortcuts.keys.length} shortcut(s) that work only in this workspace`);
  const tl = Object.keys(c.terminal?.layouts ?? {}).length;
  if (tl) lines.push(`Make ${tl} terminal layout(s) available`);
  if (c.terminal?.openOnStartup) {
    const cmds = (c.terminal.layouts?.[c.terminal.openOnStartup] ?? [])
      .map((t) => t.command)
      .filter((x): x is string => !!x);
    lines.push(
      `Open terminal layout "${c.terminal.openOnStartup}" when this folder opens` +
        (cmds.length ? `, running: ${cmds.join(' | ')}` : ''),
    );
  }
  if (c.terminal?.snippets?.length) lines.push(`Add ${c.terminal.snippets.length} terminal snippet(s)`);
  if (c.extensions?.required?.length) lines.push(`Check that ${c.extensions.required.length} required extension(s) are installed`);
  if (c.extensions?.unwanted?.length) lines.push(`Warn about ${c.extensions.unwanted.length} unwanted extension(s)`);
  return lines;
}

export const STARTER_CONFIG: GearedConfig = {
  gui: {
    preset: 'Focus',
    accent: '#0a7ea4',
    settings: { 'editor.fontSize': 14, 'editor.minimap.enabled': false },
    statusButtons: [{ text: '$(beaker) Test', tooltip: 'Run the test task', command: 'workbench.action.tasks.test' }],
  },
  shortcuts: {
    macros: { 'save-and-format': ['editor.action.formatDocument', 'workbench.action.files.save'] },
    keys: [{ key: 'ctrl+alt+g f', mac: 'cmd+alt+g f', macro: 'save-and-format', when: 'editorTextFocus' }],
  },
  terminal: {
    layouts: {
      dev: [
        { name: 'shell', icon: 'terminal', color: 'terminal.ansiBlue' },
        { name: 'git', command: 'git status', icon: 'git-branch', color: 'terminal.ansiGreen', split: true },
      ],
    },
    snippets: [{ label: 'Git log (last 10)', command: 'git log --oneline -10' }],
  },
  extensions: {
    required: [],
    unwanted: [],
  },
};

/** Merge two configs (multi-root windows): later folders win for single values; lists add up. */
export function mergeConfigs(a: GearedConfig, b: GearedConfig): GearedConfig {
  return {
    gui: {
      preset: b.gui?.preset ?? a.gui?.preset,
      accent: b.gui?.accent ?? a.gui?.accent,
      settings: { ...(a.gui?.settings ?? {}), ...(b.gui?.settings ?? {}) },
      layouts: mergeNamed(a.gui?.layouts, b.gui?.layouts),
      statusButtons: [...(a.gui?.statusButtons ?? []), ...(b.gui?.statusButtons ?? [])],
    },
    shortcuts: {
      macros: mergeNamed(a.shortcuts?.macros, b.shortcuts?.macros),
      keys: [...(a.shortcuts?.keys ?? []), ...(b.shortcuts?.keys ?? [])],
    },
    terminal: {
      layouts: mergeNamed(a.terminal?.layouts, b.terminal?.layouts),
      snippets: mergeByKey(a.terminal?.snippets, b.terminal?.snippets, (s) => s.label),
      openOnStartup: b.terminal?.openOnStartup ?? a.terminal?.openOnStartup,
    },
    extensions: {
      required: [...new Set([...(a.extensions?.required ?? []), ...(b.extensions?.required ?? [])])],
      unwanted: [...new Set([...(a.extensions?.unwanted ?? []), ...(b.extensions?.unwanted ?? [])])],
      sets: mergeNamed(a.extensions?.sets, b.extensions?.sets),
    },
  };
}

/**
 * A shared .vscode/geared.json may not choose a terminal's shell program, its arguments or its environment:
 * those run before anything is shown. Only `command`, which the confirmation lists, is kept. Returns what was dropped.
 */
export function stripWorkspaceShells(c: GearedConfig): string[] {
  const dropped: string[] = [];
  for (const [name, specs] of Object.entries(c.terminal?.layouts ?? {})) {
    specs.forEach((t, i) => {
      for (const k of ['shellPath', 'shellArgs', 'env'] as const) {
        if (t[k] !== undefined) {
          delete t[k];
          dropped.push(`terminal layout "${name}" / ${t.name || `terminal ${i + 1}`}: ${k} is ignored in a shared file`);
        }
      }
    });
  }
  return dropped;
}

const MAX_SHOWN = 200;
const clip = (s: string) => (s.length > MAX_SHOWN ? `${s.slice(0, MAX_SHOWN - 1)}…` : s);
const withArgs = (cmd: string, args: unknown) => (args === undefined ? cmd : `${cmd} ${JSON.stringify(args)}`);

/** Every command and every piece of terminal text a config can run, one line each, for the user to read first. */
export function describeRunnables(c: GearedConfig): string[] {
  const out: string[] = [];
  for (const k of c.shortcuts?.keys ?? []) {
    out.push(`key ${k.key} → ${k.macro ? `macro ${k.macro}` : clip(withArgs(k.command ?? '', k.args))}`);
  }
  for (const [name, raw] of Object.entries(c.shortcuts?.macros ?? {})) {
    for (const s of parseMacro(raw).steps) out.push(`macro ${name} → ${clip(describeStep(s))}`);
  }
  for (const b of c.gui?.statusButtons ?? []) {
    if (b.command) out.push(`button "${b.text}" → ${clip(withArgs(b.command, b.args))}`);
    if (b.macro) out.push(`button "${b.text}" → macro ${b.macro}`);
    if (b.terminal) out.push(`button "${b.text}" → terminal: ${clip(b.terminal)}`);
  }
  for (const s of c.terminal?.snippets ?? []) out.push(`snippet "${s.label}" → terminal: ${clip(s.command)}`);
  for (const [name, specs] of Object.entries(c.terminal?.layouts ?? {})) {
    specs.forEach((t, i) => {
      if (t.command) out.push(`layout ${name} / ${t.name || `terminal ${i + 1}`} → terminal: ${clip(t.command)}`);
    });
  }
  return out;
}

/** The look settings a config writes to .vscode/settings.json, after the safety filter. */
export function lookSettingsOf(c: GearedConfig): { safe: Record<string, unknown>; refused: string[] } {
  const preset = c.gui?.preset ? BUILTIN_PRESETS.find((p) => p.name === c.gui!.preset)?.settings ?? c.gui?.layouts?.[c.gui.preset] ?? {} : {};
  return filterLookSettings({ ...preset, ...(c.gui?.settings ?? {}) });
}
