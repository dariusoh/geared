// Color math for the accent color and Theme Forge. Hex in, hex out.

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export function parseHex(input: string): RGB | undefined {
  const s = input.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(s)) {
    return {
      r: parseInt(s[0] + s[0], 16),
      g: parseInt(s[1] + s[1], 16),
      b: parseInt(s[2] + s[2], 16),
    };
  }
  if (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)) {
    return {
      r: parseInt(s.slice(0, 2), 16),
      g: parseInt(s.slice(2, 4), 16),
      b: parseInt(s.slice(4, 6), 16),
    };
  }
  return undefined;
}

const clamp = (n: number, lo = 0, hi = 255) => Math.min(hi, Math.max(lo, n));

export function toHex(c: RGB, alpha?: number): string {
  const h = (n: number) => Math.round(clamp(n)).toString(16).padStart(2, '0');
  const a = alpha === undefined ? '' : h(alpha * 255);
  return `#${h(c.r)}${h(c.g)}${h(c.b)}${a}`;
}

/** WCAG relative luminance. */
export function luminance(c: RGB): number {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
}

export function contrast(a: RGB, b: RGB): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export function isDark(c: RGB): boolean {
  return luminance(c) < 0.2;
}

/** Black or white, whichever reads better on the given background. */
export function readableOn(bg: RGB): string {
  const white = { r: 255, g: 255, b: 255 };
  const black = { r: 0, g: 0, b: 0 };
  return contrast(bg, white) >= contrast(bg, black) ? '#ffffff' : '#000000';
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

/** Workbench colors that carry an accent: bars, badges, focus rings, buttons. */
export function accentColors(accentHex: string): Record<string, string> {
  const a = parseHex(accentHex);
  if (!a) {
    throw new Error(`Not a color: ${accentHex}`);
  }
  const fg = readableOn(a);
  const hex = toHex(a);
  const soft = toHex(a, 0.35);
  return {
    'activityBar.activeBorder': hex,
    'activityBarBadge.background': hex,
    'activityBarBadge.foreground': fg,
    'statusBar.background': hex,
    'statusBar.foreground': fg,
    'statusBarItem.hoverBackground': toHex(mix(a, parseHex(fg)!, 0.15)),
    'statusBar.debuggingBackground': toHex(mix(a, { r: 200, g: 60, b: 40 }, 0.5)),
    'titleBar.activeBackground': hex,
    'titleBar.activeForeground': fg,
    'titleBar.inactiveBackground': toHex(a, 0.7),
    'titleBar.inactiveForeground': fg === '#ffffff' ? '#ffffffaa' : '#000000aa',
    'tab.activeBorderTop': hex,
    'panelTitle.activeBorder': hex,
    'focusBorder': soft,
    'progressBar.background': hex,
    'button.background': hex,
    'button.foreground': fg,
    'badge.background': hex,
    'badge.foreground': fg,
    'editorCursor.foreground': hex,
    'terminalCursor.foreground': hex,
    'selection.background': soft,
  };
}

/**
 * Theme Forge: a full window palette from a background, a text color and an accent.
 * Surfaces are steps between background and text; the accent goes where VS Code uses one.
 */
export function forgePalette(bgHex: string, fgHex: string, accentHex: string): Record<string, string> {
  const bg = parseHex(bgHex);
  const fg = parseHex(fgHex);
  const ac = parseHex(accentHex);
  if (!bg || !fg || !ac) {
    throw new Error('Theme Forge needs three colors such as #1e1e2e');
  }
  const step = (t: number) => toHex(mix(bg, fg, t));
  const dark = isDark(bg);
  const sunken = toHex(mix(bg, dark ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 }, 0.25));
  const raised = step(0.06);
  const line = step(0.14);
  const muted = step(0.55);
  const acHex = toHex(ac);
  const acFg = readableOn(ac);
  return {
    ...accentColors(accentHex),
    'foreground': toHex(fg),
    'descriptionForeground': muted,
    'icon.foreground': step(0.75),
    'editor.background': toHex(bg),
    'editor.foreground': toHex(fg),
    'editorLineNumber.foreground': step(0.35),
    'editorLineNumber.activeForeground': toHex(fg),
    'editor.lineHighlightBackground': step(0.04),
    'editor.selectionBackground': toHex(ac, 0.3),
    'editor.inactiveSelectionBackground': toHex(ac, 0.15),
    'editor.findMatchBackground': toHex(ac, 0.45),
    'editor.findMatchHighlightBackground': toHex(ac, 0.2),
    'editorIndentGuide.background1': step(0.1),
    'editorIndentGuide.activeBackground1': step(0.3),
    'editorWhitespace.foreground': step(0.2),
    'editorGroupHeader.tabsBackground': sunken,
    'editorGroup.border': line,
    'tab.activeBackground': toHex(bg),
    'tab.activeForeground': toHex(fg),
    'tab.inactiveBackground': sunken,
    'tab.inactiveForeground': muted,
    'tab.border': line,
    'sideBar.background': sunken,
    'sideBar.foreground': step(0.8),
    'sideBar.border': line,
    'sideBarSectionHeader.background': sunken,
    'sideBarTitle.foreground': step(0.8),
    'activityBar.background': sunken,
    'activityBar.foreground': toHex(fg),
    'activityBar.inactiveForeground': step(0.45),
    'activityBar.border': line,
    'panel.background': sunken,
    'panel.border': line,
    'terminal.background': sunken,
    'terminal.foreground': toHex(fg),
    'input.background': raised,
    'input.foreground': toHex(fg),
    'input.border': line,
    'input.placeholderForeground': step(0.4),
    'dropdown.background': raised,
    'dropdown.border': line,
    'list.activeSelectionBackground': toHex(ac, 0.35),
    'list.activeSelectionForeground': toHex(fg),
    'list.inactiveSelectionBackground': step(0.1),
    'list.hoverBackground': step(0.07),
    'list.highlightForeground': acHex,
    'quickInput.background': raised,
    'editorWidget.background': raised,
    'editorWidget.border': line,
    'editorHoverWidget.background': raised,
    'editorHoverWidget.border': line,
    'menu.background': raised,
    'menu.foreground': toHex(fg),
    'menu.selectionBackground': acHex,
    'menu.selectionForeground': acFg,
    'scrollbarSlider.background': toHex(fg, 0.12),
    'scrollbarSlider.hoverBackground': toHex(fg, 0.2),
    'scrollbarSlider.activeBackground': toHex(fg, 0.3),
    'textLink.foreground': acHex,
    'textLink.activeForeground': acHex,
    'widget.shadow': '#00000055',
  };
}

export const SWATCHES: { label: string; hex: string }[] = [
  { label: 'Indigo', hex: '#5b5bd6' },
  { label: 'Ocean', hex: '#0a7ea4' },
  { label: 'Teal', hex: '#0f8f7e' },
  { label: 'Forest', hex: '#2f7d32' },
  { label: 'Lime', hex: '#7cb518' },
  { label: 'Amber', hex: '#d98e04' },
  { label: 'Ember', hex: '#d1495b' },
  { label: 'Magenta', hex: '#b5179e' },
  { label: 'Violet', hex: '#7b2cbf' },
  { label: 'Slate', hex: '#4a5568' },
];
