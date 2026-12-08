// Shortcut Coach: notice repeated mouse work and name the shortcut that does it.
// Only what the VS Code API reports is used: selection changes made with the mouse, and scrolling.

export type CoachEvent =
  | { type: 'mouseSelect'; selections: { startLine: number; startChar: number; endLine: number; endChar: number; isWord: boolean }[]; lineLengths: number[] }
  | { type: 'mouseJump'; fromLine: number; toLine: number }
  | { type: 'scroll'; lines: number };

export interface Tip {
  rule: string;
  command: string;
  what: string;
  /** Used when the real default key cannot be looked up. */
  fallbackKey: { win: string; mac: string; linux: string };
}

export const TIPS: Record<string, Tip> = {
  line: {
    rule: 'line',
    command: 'expandLineSelection',
    what: 'select the whole line',
    fallbackKey: { win: 'ctrl+l', mac: 'cmd+l', linux: 'ctrl+l' },
  },
  word: {
    rule: 'word',
    command: 'editor.action.addSelectionToNextFindMatch',
    what: 'select the word at the cursor, and the next match each time you press it again',
    fallbackKey: { win: 'ctrl+d', mac: 'cmd+d', linux: 'ctrl+d' },
  },
  cursors: {
    rule: 'cursors',
    command: 'editor.action.insertCursorBelow',
    what: 'add a cursor on the line below',
    fallbackKey: { win: 'ctrl+alt+down', mac: 'cmd+alt+down', linux: 'shift+alt+down' },
  },
  jump: {
    rule: 'jump',
    command: 'workbench.action.gotoLine',
    what: 'jump to a line number',
    fallbackKey: { win: 'ctrl+g', mac: 'ctrl+g', linux: 'ctrl+g' },
  },
  scroll: {
    rule: 'scroll',
    command: 'workbench.action.gotoSymbol',
    what: 'jump to a function or heading in this file',
    fallbackKey: { win: 'ctrl+shift+o', mac: 'cmd+shift+o', linux: 'ctrl+shift+o' },
  },
};

export const THRESHOLDS: Record<string, number> = { line: 4, word: 6, cursors: 3, jump: 5, scroll: 6 };
const WINDOW_MS = 15 * 60 * 1000;
const FAR_JUMP_LINES = 60;
const LONG_SCROLL_LINES = 150;

export function classify(e: CoachEvent): string | undefined {
  if (e.type === 'mouseSelect') {
    if (e.selections.length > 1) {
      return 'cursors';
    }
    const s = e.selections[0];
    if (!s) {
      return undefined;
    }
    const fullLine =
      s.startChar === 0 &&
      ((s.endLine === s.startLine + 1 && s.endChar === 0) ||
        (s.endLine === s.startLine && s.endChar > 0 && s.endChar >= (e.lineLengths[0] ?? Infinity)));
    if (fullLine) {
      return 'line';
    }
    if (s.isWord && s.startLine === s.endLine && s.endChar > s.startChar) {
      return 'word';
    }
    return undefined;
  }
  if (e.type === 'mouseJump') {
    return Math.abs(e.toLine - e.fromLine) >= FAR_JUMP_LINES ? 'jump' : undefined;
  }
  return Math.abs(e.lines) >= LONG_SCROLL_LINES ? 'scroll' : undefined;
}

export interface CoachState {
  hits: Record<string, number[]>;
  lastTipAt: number;
  shown: Record<string, number>;
  dismissed: string[];
}

export const emptyCoachState = (): CoachState => ({ hits: {}, lastTipAt: 0, shown: {}, dismissed: [] });

/**
 * Record one event. Returns the rule to suggest now, if its count in the last 15 minutes reached the
 * threshold, the quiet period has passed, and the user has not turned that tip off.
 */
export function observe(state: CoachState, e: CoachEvent, now: number, quietMs: number): string | undefined {
  const rule = classify(e);
  if (!rule || state.dismissed.includes(rule)) {
    return undefined;
  }
  const list = (state.hits[rule] ?? []).filter((t) => now - t < WINDOW_MS);
  list.push(now);
  state.hits[rule] = list;
  if (list.length < THRESHOLDS[rule] || now - state.lastTipAt < quietMs) {
    return undefined;
  }
  state.lastTipAt = now;
  state.hits[rule] = [];
  state.shown[rule] = (state.shown[rule] ?? 0) + 1;
  return rule;
}
