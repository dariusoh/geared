// What an installed extension asks for, read from its package.json. Used by the Extensions view.

export interface AuditInput {
  id: string;
  packageJSON: Record<string, unknown>;
  isActive: boolean;
}

export interface AuditResult {
  id: string;
  name: string;
  version: string;
  publisher: string;
  isActive: boolean;
  /** Starts with every window: activation "*" or "onStartupFinished". */
  startsAlways: boolean;
  startsOn: string[];
  keybindings: number;
  commands: number;
  settings: number;
  views: number;
  themes: number;
  languages: number;
  untrusted: 'supported' | 'limited' | 'not supported' | 'unknown';
  runsCode: boolean;
  dependencies: string[];
  proposedApis: string[];
  kind: string[];
  notes: string[];
  group: 'startup' | 'active' | 'idle' | 'themes';
}

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function countSettings(configuration: unknown): number {
  const blocks = Array.isArray(configuration) ? configuration : configuration ? [configuration] : [];
  let n = 0;
  for (const b of blocks) {
    const props = b && typeof b === 'object' ? (b as { properties?: unknown }).properties : undefined;
    if (props && typeof props === 'object') {
      n += Object.keys(props).length;
    }
  }
  return n;
}

export function auditExtension(input: AuditInput): AuditResult {
  const p = input.packageJSON;
  const contributes = (p.contributes && typeof p.contributes === 'object' ? p.contributes : {}) as Record<string, unknown>;
  const events = arr(p.activationEvents).filter((e): e is string => typeof e === 'string');
  const startsAlways = events.includes('*') || events.includes('onStartupFinished');
  const views = contributes.views && typeof contributes.views === 'object'
    ? Object.values(contributes.views as Record<string, unknown>).reduce<number>((n, v) => n + arr(v).length, 0)
    : 0;
  const caps = (p.capabilities && typeof p.capabilities === 'object' ? p.capabilities : {}) as Record<string, unknown>;
  const ut = caps.untrustedWorkspaces as { supported?: unknown } | undefined;
  const untrusted: AuditResult['untrusted'] =
    ut?.supported === true ? 'supported' : ut?.supported === 'limited' ? 'limited' : ut?.supported === false ? 'not supported' : 'unknown';
  const runsCode = typeof p.main === 'string' || typeof p.browser === 'string';
  const deps = arr(p.extensionDependencies).filter((d): d is string => typeof d === 'string');
  const proposed = arr(p.enabledApiProposals).filter((d): d is string => typeof d === 'string');
  const themes = arr(contributes.themes).length + arr(contributes.iconThemes).length + arr(contributes.productIconThemes).length;
  const keybindings = arr(contributes.keybindings).length;
  const notes: string[] = [];
  if (startsAlways) {
    notes.push(events.includes('*') ? 'Starts as soon as VS Code opens' : 'Starts shortly after every window opens');
  }
  if (keybindings > 0) {
    notes.push(`Adds ${keybindings} keyboard shortcut${keybindings === 1 ? '' : 's'}`);
  }
  if (untrusted === 'supported' && runsCode) {
    notes.push('Runs in untrusted (downloaded) workspaces too');
  }
  if (proposed.length) {
    notes.push(`Uses proposed VS Code APIs: ${proposed.join(', ')}`);
  }
  if (deps.length) {
    notes.push(`Needs: ${deps.join(', ')}`);
  }
  if (!runsCode) {
    notes.push('No code, only contributions (themes, snippets, grammars)');
  }
  const group: AuditResult['group'] = !runsCode && themes > 0 ? 'themes' : startsAlways ? 'startup' : input.isActive ? 'active' : 'idle';
  return {
    id: input.id,
    name: typeof p.displayName === 'string' && !p.displayName.startsWith('%') ? p.displayName : String(p.name ?? input.id),
    version: String(p.version ?? ''),
    publisher: String(p.publisher ?? ''),
    isActive: input.isActive,
    startsAlways,
    startsOn: events,
    keybindings,
    commands: arr(contributes.commands).length,
    settings: countSettings(contributes.configuration),
    views,
    themes,
    languages: arr(contributes.languages).length,
    untrusted,
    runsCode,
    dependencies: deps,
    proposedApis: proposed,
    kind: arr(p.extensionKind).filter((k): k is string => typeof k === 'string'),
    notes,
    group,
  };
}

export const GROUP_LABELS: Record<AuditResult['group'], string> = {
  startup: 'Start with every window',
  active: 'Running now',
  idle: 'Waiting (start when needed)',
  themes: 'Themes and contributions only',
};

/** Compare installed IDs with workspace rules. IDs compare case-insensitively, as VS Code does. */
export function checkRules(installed: string[], active: string[], required: string[], unwanted: string[]) {
  const lower = (s: string) => s.toLowerCase();
  const have = new Set(installed.map(lower));
  const running = new Set(active.map(lower));
  return {
    missing: required.filter((r) => !have.has(lower(r))),
    unwantedInstalled: unwanted.filter((u) => have.has(lower(u))),
    unwantedRunning: unwanted.filter((u) => running.has(lower(u))),
  };
}
