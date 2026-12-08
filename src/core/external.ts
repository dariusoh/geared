// Opening a folder in an external terminal app: the command each app needs, per platform.

export type ExternalApp =
  | 'windowsTerminal'
  | 'warp'
  | 'wezterm'
  | 'alacritty'
  | 'kitty'
  | 'iterm'
  | 'terminalApp'
  | 'ghostty'
  | 'gnomeTerminal'
  | 'konsole'
  | 'custom';

export type LaunchSpec =
  | { kind: 'spawn'; command: string; args: string[] }
  | { kind: 'uri'; uri: string }
  | { kind: 'shell'; commandLine: string }
  | { kind: 'error'; message: string };

export interface AppInfo {
  id: ExternalApp;
  label: string;
  platforms: NodeJS.Platform[];
  /** Program looked up on PATH to tell whether it is installed (none: cannot tell). */
  probe?: string;
}

export const APPS: AppInfo[] = [
  { id: 'windowsTerminal', label: 'Windows Terminal', platforms: ['win32'], probe: 'wt' },
  { id: 'warp', label: 'Warp', platforms: ['win32', 'darwin', 'linux'] },
  { id: 'wezterm', label: 'WezTerm', platforms: ['win32', 'darwin', 'linux'], probe: 'wezterm' },
  { id: 'alacritty', label: 'Alacritty', platforms: ['win32', 'darwin', 'linux'], probe: 'alacritty' },
  { id: 'kitty', label: 'kitty', platforms: ['darwin', 'linux'], probe: 'kitty' },
  { id: 'ghostty', label: 'Ghostty', platforms: ['darwin', 'linux'], probe: 'ghostty' },
  { id: 'iterm', label: 'iTerm2', platforms: ['darwin'] },
  { id: 'terminalApp', label: 'Terminal (macOS)', platforms: ['darwin'] },
  { id: 'gnomeTerminal', label: 'GNOME Terminal', platforms: ['linux'], probe: 'gnome-terminal' },
  { id: 'konsole', label: 'Konsole', platforms: ['linux'], probe: 'konsole' },
  { id: 'custom', label: 'My own command…', platforms: ['win32', 'darwin', 'linux'] },
];

/** Quote one argument for the platform's shell (only used for the user's own custom command line). */
export function shellQuote(s: string, platform: NodeJS.Platform): string {
  if (platform === 'win32') {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export function launchSpec(app: ExternalApp, platform: NodeJS.Platform, cwd: string, customTemplate = ''): LaunchSpec {
  const info = APPS.find((a) => a.id === app);
  if (!info) {
    return { kind: 'error', message: `Unknown terminal app: ${app}` };
  }
  if (!info.platforms.includes(platform)) {
    return { kind: 'error', message: `${info.label} is not available on this system` };
  }
  switch (app) {
    case 'windowsTerminal':
      return { kind: 'spawn', command: 'wt.exe', args: ['-d', cwd] };
    case 'warp':
      return { kind: 'uri', uri: `warp://action/new_tab?path=${encodeURIComponent(cwd)}` };
    case 'wezterm':
      return { kind: 'spawn', command: 'wezterm', args: ['start', '--cwd', cwd] };
    case 'alacritty':
      return { kind: 'spawn', command: 'alacritty', args: ['--working-directory', cwd] };
    case 'kitty':
      return { kind: 'spawn', command: 'kitty', args: ['--directory', cwd] };
    case 'ghostty':
      return platform === 'darwin'
        ? { kind: 'spawn', command: 'open', args: ['-na', 'Ghostty', '--args', `--working-directory=${cwd}`] }
        : { kind: 'spawn', command: 'ghostty', args: [`--working-directory=${cwd}`] };
    case 'iterm':
      return { kind: 'spawn', command: 'open', args: ['-a', 'iTerm', cwd] };
    case 'terminalApp':
      return { kind: 'spawn', command: 'open', args: ['-a', 'Terminal', cwd] };
    case 'gnomeTerminal':
      return { kind: 'spawn', command: 'gnome-terminal', args: [`--working-directory=${cwd}`] };
    case 'konsole':
      return { kind: 'spawn', command: 'konsole', args: ['--workdir', cwd] };
    case 'custom': {
      const t = customTemplate.trim();
      if (!t) {
        return { kind: 'error', message: 'Set "geared.terminal.externalCommand" first' };
      }
      // The folder name is never trusted inside the template's own quotes: in "${cwd}" a POSIX shell
      // still runs $(...) and backticks. Drop those quotes and insert the folder fully quoted.
      const quoted = shellQuote(cwd, platform);
      const line = t.replace(/(["'])\$\{cwd\}\1/g, () => quoted).replace(/\$\{cwd\}/g, () => quoted);
      return { kind: 'shell', commandLine: line };
    }
  }
}

/** VS Code's own "external terminal" settings for an app, so its built-in command uses it too. */
export function vscodeExternalSetting(app: ExternalApp, platform: NodeJS.Platform): { key: string; value: string } | undefined {
  if (platform === 'win32') {
    const exe: Partial<Record<ExternalApp, string>> = { windowsTerminal: 'wt.exe', wezterm: 'wezterm.exe', alacritty: 'alacritty.exe' };
    return exe[app] ? { key: 'terminal.external.windowsExec', value: exe[app]! } : undefined;
  }
  if (platform === 'darwin') {
    const app2: Partial<Record<ExternalApp, string>> = { iterm: 'iTerm.app', terminalApp: 'Terminal.app', ghostty: 'Ghostty.app', warp: 'Warp.app', wezterm: 'WezTerm.app', kitty: 'kitty.app', alacritty: 'Alacritty.app' };
    return app2[app] ? { key: 'terminal.external.osxExec', value: app2[app]! } : undefined;
  }
  const bin: Partial<Record<ExternalApp, string>> = { gnomeTerminal: 'gnome-terminal', konsole: 'konsole', kitty: 'kitty', alacritty: 'alacritty', wezterm: 'wezterm', ghostty: 'ghostty' };
  return bin[app] ? { key: 'terminal.external.linuxExec', value: bin[app]! } : undefined;
}
