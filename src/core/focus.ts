// Focus follows mouse, for editors: decide whether resting the pointer on an editor should focus it.

export interface VisibleEditor {
  uri: string;
  viewColumn: number | undefined;
}

export interface FocusInput {
  hoverUri: string;
  activeUri: string | undefined;
  activeColumn: number | undefined;
  visible: VisibleEditor[];
  lastTypedAt: number;
  now: number;
  typingGuardMs: number;
}

/** The view column to focus, or undefined to leave focus where it is. */
export function focusTarget(i: FocusInput): number | undefined {
  if (i.now - i.lastTypedAt < i.typingGuardMs) {
    return undefined;
  }
  const others = i.visible.filter((v) => v.uri === i.hoverUri && v.viewColumn !== i.activeColumn);
  if (others.length !== 1) {
    // Not visible elsewhere, or open in several other groups: the hover does not say which one.
    return undefined;
  }
  if (i.hoverUri === i.activeUri && i.visible.filter((v) => v.uri === i.hoverUri).length > 1) {
    // Same file in two groups: a hover can come from either, so do not guess.
    return undefined;
  }
  return others[0].viewColumn;
}
