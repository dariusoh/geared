// Text edits on keybindings.json that keep the user's comments and formatting.
import { applyEdits, FormattingOptions, modify, parse, ParseError } from 'jsonc-parser';

export interface KeyEntry {
  key: string;
  command: string;
  when?: string;
  args?: unknown;
}

const FORMAT: FormattingOptions = { insertSpaces: true, tabSize: 4, eol: '\n' };

export function parseList(text: string): unknown[] {
  const errors: ParseError[] = [];
  const data = parse(text.trim() ? text : '[]', errors, { allowTrailingComma: true });
  if (errors.length || !Array.isArray(data)) {
    throw new Error('keybindings.json has a syntax error; fix it first, then try again');
  }
  return data;
}

/** Append entries to a keybindings.json text. */
export function appendEntries(text: string, entries: KeyEntry[]): string {
  parseList(text);
  let out = text.trim() ? text : '[\n]';
  for (const e of entries) {
    const clean: Record<string, unknown> = { key: e.key, command: e.command };
    if (e.when) clean.when = e.when;
    if (e.args !== undefined) clean.args = e.args;
    out = applyEdits(out, modify(out, [-1], clean, { isArrayInsertion: true, formattingOptions: FORMAT }));
  }
  return out;
}

const same = (a: KeyEntry, b: Record<string, unknown>) =>
  a.key === b.key && a.command === b.command && (a.when ?? '') === (b.when ?? '') && JSON.stringify(a.args) === JSON.stringify(b.args);

/** Remove entries equal to any of `entries`. Returns the new text and how many were removed. */
export function removeEntries(text: string, entries: KeyEntry[]): { text: string; removed: number } {
  const list = parseList(text);
  const hits: number[] = [];
  list.forEach((item, i) => {
    if (item && typeof item === 'object' && entries.some((e) => same(e, item as Record<string, unknown>))) {
      hits.push(i);
    }
  });
  let out = text;
  for (const i of hits.reverse()) {
    out = applyEdits(out, modify(out, [i], undefined, { formattingOptions: FORMAT }));
  }
  return { text: out, removed: hits.length };
}
