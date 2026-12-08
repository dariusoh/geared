// The settings the Studio shows, grouped the way people asked for them.
// A control is drawn from `type`; if the running VS Code stores a different type, the Studio falls back
// to a JSON field, and settings it does not know are hidden.

export type ControlType = 'bool' | 'enum' | 'number' | 'text' | 'color';

export interface CatalogItem {
  key: string;
  label: string;
  type: ControlType;
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  restart?: boolean;
}

export interface CatalogSection {
  id: string;
  title: string;
  intro: string;
  items: CatalogItem[];
}

export const CATALOG: CatalogSection[] = [
  {
    id: 'window',
    title: 'Window and bars',
    intro: 'Where the bars sit, what they show, how dense the window is.',
    items: [
      { key: 'window.zoomLevel', label: 'Zoom level', type: 'number', min: -3, max: 5, step: 0.5 },
      { key: 'workbench.activityBar.location', label: 'Activity bar', type: 'enum', options: ['default', 'top', 'bottom', 'hidden'] },
      { key: 'workbench.sideBar.location', label: 'Side bar side', type: 'enum', options: ['left', 'right'] },
      { key: 'workbench.panel.defaultLocation', label: 'Panel opens at', type: 'enum', options: ['bottom', 'left', 'right'] },
      { key: 'workbench.statusBar.visible', label: 'Status bar', type: 'bool' },
      { key: 'window.commandCenter', label: 'Command center in title bar', type: 'bool' },
      { key: 'workbench.layoutControl.enabled', label: 'Layout buttons in title bar', type: 'bool' },
      { key: 'window.titleBarStyle', label: 'Title bar style', type: 'enum', options: ['custom', 'native'], restart: true },
      { key: 'window.density.editorTabHeight', label: 'Tab height', type: 'enum', options: ['default', 'compact'] },
      { key: 'workbench.tree.indent', label: 'Tree indent (px)', type: 'number', min: 4, max: 40, step: 1 },
      { key: 'workbench.list.smoothScrolling', label: 'Smooth list scrolling', type: 'bool' },
      { key: 'workbench.reduceMotion', label: 'Reduce motion', type: 'enum', options: ['auto', 'on', 'off'] },
    ],
  },
  {
    id: 'tabs',
    title: 'Tabs and editor groups',
    intro: 'How tabs look and behave.',
    items: [
      { key: 'workbench.editor.showTabs', label: 'Tabs', type: 'enum', options: ['multiple', 'single', 'none'] },
      { key: 'workbench.editor.tabSizing', label: 'Tab sizing', type: 'enum', options: ['fit', 'shrink', 'fixed'] },
      { key: 'workbench.editor.wrapTabs', label: 'Wrap tabs onto more rows', type: 'bool' },
      { key: 'workbench.editor.enablePreview', label: 'Preview tabs (single click)', type: 'bool' },
      { key: 'workbench.editor.highlightModifiedTabs', label: 'Mark unsaved tabs', type: 'bool' },
      { key: 'workbench.editor.tabActionLocation', label: 'Close button side', type: 'enum', options: ['right', 'left'] },
    ],
  },
  {
    id: 'text',
    title: 'Editor text and cursor',
    intro: 'Fonts, cursor, and what is drawn around the code.',
    items: [
      { key: 'editor.fontSize', label: 'Font size', type: 'number', min: 6, max: 40, step: 1 },
      { key: 'editor.fontFamily', label: 'Font family', type: 'text' },
      { key: 'editor.lineHeight', label: 'Line height (0 = auto)', type: 'number', min: 0, max: 60, step: 1 },
      { key: 'editor.fontLigatures', label: 'Font ligatures', type: 'bool' },
      { key: 'editor.cursorStyle', label: 'Cursor shape', type: 'enum', options: ['line', 'block', 'underline', 'line-thin', 'block-outline', 'underline-thin'] },
      { key: 'editor.cursorBlinking', label: 'Cursor blinking', type: 'enum', options: ['blink', 'smooth', 'phase', 'expand', 'solid'] },
      { key: 'editor.cursorSmoothCaretAnimation', label: 'Smooth cursor movement', type: 'enum', options: ['off', 'explicit', 'on'] },
      { key: 'editor.lineNumbers', label: 'Line numbers', type: 'enum', options: ['on', 'off', 'relative', 'interval'] },
      { key: 'editor.wordWrap', label: 'Word wrap', type: 'enum', options: ['off', 'on', 'wordWrapColumn', 'bounded'] },
      { key: 'editor.minimap.enabled', label: 'Minimap', type: 'bool' },
      { key: 'breadcrumbs.enabled', label: 'Breadcrumbs', type: 'bool' },
      { key: 'editor.stickyScroll.enabled', label: 'Sticky scroll', type: 'bool' },
      { key: 'editor.renderWhitespace', label: 'Show whitespace', type: 'enum', options: ['none', 'boundary', 'selection', 'trailing', 'all'] },
      { key: 'editor.renderLineHighlight', label: 'Current line highlight', type: 'enum', options: ['none', 'gutter', 'line', 'all'] },
      { key: 'editor.bracketPairColorization.enabled', label: 'Colored bracket pairs', type: 'bool' },
      { key: 'editor.guides.bracketPairs', label: 'Bracket pair guides', type: 'enum', options: ['true', 'active', 'false'] },
    ],
  },
  {
    id: 'mouse',
    title: 'Mouse and modifier keys',
    intro: 'VS Code hard-codes most mouse gestures; these are every mouse behavior it lets you change, in one place.',
    items: [
      { key: 'editor.multiCursorModifier', label: 'Add cursor with', type: 'enum', options: ['alt', 'ctrlCmd'], hint: 'The other key then opens definitions on click.' },
      { key: 'editor.definitionLinkOpensInPeek', label: 'Ctrl/Cmd+click opens a peek, not a jump', type: 'bool' },
      { key: 'editor.mouseWheelZoom', label: 'Ctrl/Cmd + wheel zooms the font', type: 'bool' },
      { key: 'editor.mouseWheelScrollSensitivity', label: 'Wheel scroll speed', type: 'number', min: 0.1, max: 5, step: 0.1 },
      { key: 'editor.fastScrollSensitivity', label: 'Alt + wheel scroll speed', type: 'number', min: 1, max: 20, step: 1 },
      { key: 'editor.dragAndDrop', label: 'Drag selected text to move it', type: 'bool' },
      { key: 'editor.columnSelection', label: 'Mouse drag selects a column', type: 'bool' },
      { key: 'editor.hover.delay', label: 'Hover delay (ms)', type: 'number', min: 0, max: 3000, step: 50 },
      { key: 'editor.hover.enabled', label: 'Hover popups', type: 'bool' },
      { key: 'workbench.editor.doubleClickTabToToggleEditorGroupSizes', label: 'Double-click a tab', type: 'enum', options: ['maximize', 'expand', 'off'] },
      { key: 'terminal.integrated.rightClickBehavior', label: 'Right-click in terminal', type: 'enum', options: ['default', 'copyPaste', 'paste', 'selectWord', 'nothing'] },
      { key: 'terminal.integrated.middleClickBehavior', label: 'Middle-click in terminal', type: 'enum', options: ['default', 'paste'] },
      { key: 'terminal.integrated.altClickMovesCursor', label: 'Alt+click moves the terminal cursor', type: 'bool' },
      { key: 'terminal.integrated.copyOnSelection', label: 'Copy terminal text when selected', type: 'bool' },
    ],
  },
  {
    id: 'terminal',
    title: 'Terminal',
    intro: 'How the built-in terminal looks and where it opens.',
    items: [
      { key: 'terminal.integrated.fontSize', label: 'Font size', type: 'number', min: 6, max: 40, step: 1 },
      { key: 'terminal.integrated.fontFamily', label: 'Font family', type: 'text' },
      { key: 'terminal.integrated.lineHeight', label: 'Line height', type: 'number', min: 1, max: 3, step: 0.1 },
      { key: 'terminal.integrated.cursorStyle', label: 'Cursor shape', type: 'enum', options: ['block', 'line', 'underline'] },
      { key: 'terminal.integrated.cursorBlinking', label: 'Cursor blinking', type: 'bool' },
      { key: 'terminal.integrated.scrollback', label: 'Lines kept (scrollback)', type: 'number', min: 1000, max: 100000, step: 1000 },
      { key: 'terminal.integrated.defaultLocation', label: 'New terminals open in', type: 'enum', options: ['view', 'editor'] },
      { key: 'terminal.integrated.tabs.enabled', label: 'Terminal tabs list', type: 'bool' },
      { key: 'terminal.integrated.stickyScroll.enabled', label: 'Sticky command line', type: 'bool' },
      { key: 'terminal.integrated.smoothScrolling', label: 'Smooth scrolling', type: 'bool' },
      { key: 'terminal.integrated.gpuAcceleration', label: 'GPU acceleration', type: 'enum', options: ['auto', 'on', 'off'] },
      { key: 'terminal.integrated.confirmOnExit', label: 'Ask before closing with running terminals', type: 'enum', options: ['never', 'always', 'hasChildProcesses'] },
    ],
  },
  {
    id: 'extensions',
    title: 'Extension updates',
    intro: 'When extensions update and whether VS Code suggests new ones.',
    items: [
      { key: 'extensions.autoCheckUpdates', label: 'Check for updates', type: 'bool' },
      { key: 'extensions.autoUpdate', label: 'Install updates', type: 'enum', options: ['true', 'onlyEnabledExtensions', 'onlySelectedExtensions', 'false'] },
      { key: 'extensions.ignoreRecommendations', label: 'Hide extension recommendations', type: 'bool' },
    ],
  },
];

/** Convert a value from the Studio form into what the setting stores ("true"/"false" enum strings included). */
export function coerce(item: CatalogItem, raw: unknown, defaultValue: unknown): unknown {
  if (item.type === 'bool') {
    return raw === true || raw === 'true';
  }
  if (item.type === 'number') {
    const n = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(n)) {
      throw new Error(`${item.label}: not a number`);
    }
    const lo = item.min ?? -Infinity;
    const hi = item.max ?? Infinity;
    return Math.min(hi, Math.max(lo, n));
  }
  if (item.type === 'enum') {
    const s = String(raw);
    if (item.options && !item.options.includes(s)) {
      throw new Error(`${item.label}: "${s}" is not one of ${item.options.join(', ')}`);
    }
    // Settings such as editor.guides.bracketPairs or extensions.autoUpdate mix booleans and strings.
    if ((s === 'true' || s === 'false') && (typeof defaultValue === 'boolean' || typeof defaultValue === 'string')) {
      return typeof defaultValue === 'boolean' || s !== String(defaultValue) ? s === 'true' : s;
    }
    return s;
  }
  return String(raw);
}
