// Keybinding strings: normalizing what people type, and finding clashes with existing bindings.

const MODIFIER_ORDER = ['ctrl', 'shift', 'alt', 'meta'] as const;
type Modifier = (typeof MODIFIER_ORDER)[number];

const MODIFIER_ALIASES: Record<string, Modifier> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  shift: 'shift',
  alt: 'alt',
  option: 'alt',
  opt: 'alt',
  meta: 'meta',
  cmd: 'meta',
  command: 'meta',
  win: 'meta',
  super: 'meta',
};

const NAMED_KEYS = new Set([
  'left', 'up', 'right', 'down', 'pageup', 'pagedown', 'end', 'home', 'tab', 'enter', 'escape', 'space',
  'backspace', 'delete', 'pausebreak', 'capslock', 'insert', 'numpad_multiply', 'numpad_add',
  'numpad_separator', 'numpad_subtract', 'numpad_decimal', 'numpad_divide',
  '`', '-', '=', '[', ']', '\\', ';', "'", ',', '.', '/', 'oem_8', 'oem_102',
]);

const KEY_ALIASES: Record<string, string> = {
  esc: 'escape',
  return: 'enter',
  del: 'delete',
  ins: 'insert',
  pgup: 'pageup',
  pgdn: 'pagedown',
  arrowleft: 'left',
  arrowright: 'right',
  arrowup: 'up',
  arrowdown: 'down',
  spacebar: 'space',
  plus: '=',
  minus: '-',
  backtick: '`',
  backquote: '`',
};

export interface NormalizedKey {
  ok: boolean;
  /** Canonical form, e.g. "ctrl+alt+k" or "ctrl+k ctrl+t". */
  key: string;
  error?: string;
}

function isKeyName(k: string): boolean {
  return (
    /^[a-z0-9]$/.test(k) ||
    /^f([1-9]|1[0-9])$/.test(k) ||
    /^numpad[0-9]$/.test(k) ||
    NAMED_KEYS.has(k)
  );
}

function normalizePart(part: string, macMeta: boolean): NormalizedKey {
  // "ctrl++" means ctrl + the "+" key in some writing; VS Code spells that key "=" with shift. Keep it simple.
  const tokens = part
    .toLowerCase()
    .split('+')
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  if (tokens.length === 0) {
    return { ok: false, key: '', error: 'Empty key' };
  }
  const mods = new Set<Modifier>();
  let main: string | undefined;
  for (const raw of tokens) {
    const mod = MODIFIER_ALIASES[raw];
    if (mod) {
      mods.add(macMeta && raw === 'meta' ? 'meta' : mod);
      continue;
    }
    if (main !== undefined) {
      return { ok: false, key: '', error: `Two keys in one press: "${main}" and "${raw}". Use a space between chord parts.` };
    }
    const k = KEY_ALIASES[raw] ?? raw;
    if (!isKeyName(k)) {
      return { ok: false, key: '', error: `"${raw}" is not a key VS Code knows` };
    }
    main = k;
  }
  if (main === undefined) {
    return { ok: false, key: '', error: 'A shortcut needs a key besides the modifiers' };
  }
  const ordered = MODIFIER_ORDER.filter((m) => mods.has(m));
  return { ok: true, key: [...ordered, main].join('+') };
}

/**
 * Normalize "Ctrl+Alt+K", "cmd+k cmd+t", "ctrl + shift + p" into VS Code's canonical form.
 * On macOS VS Code writes the Command key as "cmd"; `platform` controls the spelling written back.
 */
export function normalizeKey(input: string, platform: NodeJS.Platform = process.platform): NormalizedKey {
  const parts = input
    .trim()
    .replace(/\s*\+\s*/g, '+')
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) {
    return { ok: false, key: '', error: 'Type a shortcut such as ctrl+alt+k' };
  }
  if (parts.length > 2) {
    return { ok: false, key: '', error: 'VS Code chords have at most two parts, e.g. "ctrl+k ctrl+t"' };
  }
  const out: string[] = [];
  for (const p of parts) {
    const n = normalizePart(p, platform === 'darwin');
    if (!n.ok) {
      return n;
    }
    out.push(n.key);
  }
  let key = out.join(' ');
  if (platform === 'darwin') {
    key = key.replace(/\bmeta\b/g, 'cmd');
  } else if (platform === 'win32') {
    key = key.replace(/\bmeta\b/g, 'win');
  }
  const single = out.length === 1 ? out[0] : '';
  if (single && !single.includes('+') && !/^f([1-9]|1[0-9])$/.test(single) && single !== 'escape') {
    return { ok: true, key, error: 'A key without a modifier will fire while you type. Add ctrl, alt or shift.' };
  }
  return { ok: true, key };
}

/** Canonical comparable form: modifiers in a fixed order and cmd/win/meta treated alike. */
export function comparable(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((part) => {
      const tokens = part.split('+').map((t) => t.trim()).filter(Boolean);
      const mods = new Set<Modifier>();
      let main = '';
      for (const t of tokens) {
        const m = MODIFIER_ALIASES[t];
        if (m) {
          mods.add(m);
        } else {
          main = KEY_ALIASES[t] ?? t;
        }
      }
      return [...MODIFIER_ORDER.filter((m) => mods.has(m)), main].join('+');
    })
    .join(' ');
}

export interface Binding {
  key: string;
  command: string;
  when?: string;
  source: 'default' | 'user' | 'geared';
}

export interface Conflict {
  binding: Binding;
  /** exact: same keys; prefix: one is the first half of the other's chord. */
  kind: 'exact' | 'prefix';
}

/**
 * Apply user removals ("-command") to the defaults, the way VS Code resolves keybindings.json.
 * A removal with a key removes only that key's binding; without a key it removes every binding of the command.
 */
export function effectiveBindings(defaults: Binding[], user: Binding[]): Binding[] {
  const removals = user.filter((b) => b.command.startsWith('-'));
  const kept = defaults.filter(
    (d) =>
      !removals.some((r) => {
        if (r.command.slice(1) !== d.command) {
          return false;
        }
        if (r.key && comparable(r.key) !== comparable(d.key)) {
          return false;
        }
        if (r.when && r.when !== d.when) {
          return false;
        }
        return true;
      }),
  );
  return [...kept, ...user.filter((b) => !b.command.startsWith('-'))];
}

export function findConflicts(key: string, bindings: Binding[], ignoreCommand?: string): Conflict[] {
  const want = comparable(key);
  const wantParts = want.split(' ');
  const out: Conflict[] = [];
  for (const b of bindings) {
    if (!b.key || b.command.startsWith('-') || b.command === ignoreCommand) {
      continue;
    }
    const have = comparable(b.key);
    if (have === want) {
      out.push({ binding: b, kind: 'exact' });
      continue;
    }
    const haveParts = have.split(' ');
    if (wantParts.length !== haveParts.length && wantParts[0] === haveParts[0]) {
      out.push({ binding: b, kind: 'prefix' });
    }
  }
  return out;
}

/** Read bindings out of keybindings.json-shaped data (an array of {key, command, when}). */
export function bindingsFromJson(data: unknown, source: Binding['source']): Binding[] {
  if (!Array.isArray(data)) {
    return [];
  }
  const out: Binding[] = [];
  for (const item of data) {
    if (item && typeof item === 'object' && typeof (item as { command?: unknown }).command === 'string') {
      const it = item as { key?: unknown; command: string; when?: unknown };
      out.push({
        key: typeof it.key === 'string' ? it.key : '',
        command: it.command,
        when: typeof it.when === 'string' ? it.when : undefined,
        source,
      });
    }
  }
  return out;
}

/** Pretty label for menus: "Ctrl+Alt+K", "⌘K ⌘T" style is left to VS Code; this keeps words. */
export function prettyKey(key: string): string {
  return key
    .split(' ')
    .map((part) =>
      part
        .split('+')
        .map((t) => (t.length === 1 ? t.toUpperCase() : t.charAt(0).toUpperCase() + t.slice(1)))
        .join('+'),
    )
    .join(' ');
}
