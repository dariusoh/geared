// Built-in layout presets. Settings the running VS Code does not know are skipped when applied.

export interface Preset {
  name: string;
  detail: string;
  settings: Record<string, unknown>;
}

export const BUILTIN_PRESETS: Preset[] = [
  {
    name: 'Focus',
    detail: 'Hide the activity bar, minimap and breadcrumbs; one tab; quiet gutter.',
    settings: {
      'workbench.activityBar.location': 'hidden',
      'editor.minimap.enabled': false,
      'breadcrumbs.enabled': false,
      'workbench.editor.showTabs': 'single',
      'editor.glyphMargin': false,
      'editor.renderLineHighlight': 'none',
      'window.commandCenter': false,
      'workbench.layoutControl.enabled': false,
    },
  },
  {
    name: 'Presenter',
    detail: 'Large text in editor and terminal for screen sharing and demos.',
    settings: {
      'window.zoomLevel': 1.5,
      'editor.fontSize': 18,
      'terminal.integrated.fontSize': 16,
      'editor.minimap.enabled': false,
      'breadcrumbs.enabled': false,
      'editor.cursorBlinking': 'solid',
      'editor.renderWhitespace': 'none',
      'editor.lineNumbers': 'on',
    },
  },
  {
    name: 'Minimal',
    detail: 'Only the editor: no activity bar, status bar, tabs or minimap.',
    settings: {
      'workbench.activityBar.location': 'hidden',
      'workbench.statusBar.visible': false,
      'workbench.editor.showTabs': 'none',
      'editor.minimap.enabled': false,
      'breadcrumbs.enabled': false,
      'window.commandCenter': false,
      'workbench.layoutControl.enabled': false,
      'editor.hideCursorInOverviewRuler': true,
      'editor.overviewRulerBorder': false,
    },
  },
  {
    name: 'Full IDE',
    detail: 'Everything on: tabs, minimap, breadcrumbs, sticky scroll, bracket guides.',
    settings: {
      'workbench.activityBar.location': 'default',
      'workbench.statusBar.visible': true,
      'workbench.editor.showTabs': 'multiple',
      'editor.minimap.enabled': true,
      'breadcrumbs.enabled': true,
      'window.commandCenter': true,
      'workbench.layoutControl.enabled': true,
      'editor.stickyScroll.enabled': true,
      'editor.bracketPairColorization.enabled': true,
      'editor.guides.bracketPairs': 'active',
    },
  },
  {
    name: 'Compact',
    detail: 'More code on screen: compact tabs, activity bar on top, tighter tree.',
    settings: {
      'window.density.editorTabHeight': 'compact',
      'workbench.activityBar.location': 'top',
      'workbench.tree.indent': 10,
      'editor.fontSize': 13,
      'editor.padding.top': 0,
    },
  },
  {
    name: 'Writer',
    detail: 'For prose and Markdown: wrapped lines, no numbers, roomy text.',
    settings: {
      'editor.wordWrap': 'on',
      'editor.lineNumbers': 'off',
      'editor.minimap.enabled': false,
      'editor.fontSize': 16,
      'editor.lineHeight': 26,
      'workbench.activityBar.location': 'hidden',
      'editor.renderLineHighlight': 'none',
      'breadcrumbs.enabled': false,
    },
  },
];
