// Macro steps: parsing what users write in settings or .vscode/geared.json.

export type MacroStep =
  | { kind: 'command'; command: string; args?: unknown }
  | { kind: 'terminal'; text: string; terminal?: string }
  | { kind: 'type'; text: string }
  | { kind: 'wait'; ms: number }
  | { kind: 'macro'; name: string };

export interface ParsedMacro {
  steps: MacroStep[];
  errors: string[];
}

export const MAX_WAIT_MS = 60_000;
export const MAX_STEPS = 200;
export const MAX_DEPTH = 5;

export function parseMacro(raw: unknown): ParsedMacro {
  const errors: string[] = [];
  const steps: MacroStep[] = [];
  if (!Array.isArray(raw)) {
    return { steps, errors: ['A macro is a list of steps'] };
  }
  if (raw.length > MAX_STEPS) {
    errors.push(`A macro can have at most ${MAX_STEPS} steps; the rest are ignored`);
  }
  raw.slice(0, MAX_STEPS).forEach((item, i) => {
    const where = `step ${i + 1}`;
    if (typeof item === 'string') {
      if (item.trim()) {
        steps.push({ kind: 'command', command: item.trim() });
      } else {
        errors.push(`${where}: empty command`);
      }
      return;
    }
    if (!item || typeof item !== 'object') {
      errors.push(`${where}: expected a command ID or an object`);
      return;
    }
    const o = item as Record<string, unknown>;
    if (typeof o.command === 'string' && o.command.trim()) {
      steps.push({ kind: 'command', command: o.command.trim(), args: o.args });
    } else if (typeof o.terminal === 'string') {
      steps.push({
        kind: 'terminal',
        text: o.terminal,
        terminal: typeof o.name === 'string' ? o.name : undefined,
      });
    } else if (typeof o.type === 'string') {
      steps.push({ kind: 'type', text: o.type });
    } else if (typeof o.wait === 'number' && Number.isFinite(o.wait)) {
      steps.push({ kind: 'wait', ms: Math.min(MAX_WAIT_MS, Math.max(0, Math.round(o.wait))) });
    } else if (typeof o.macro === 'string' && o.macro.trim()) {
      steps.push({ kind: 'macro', name: o.macro.trim() });
    } else {
      errors.push(`${where}: use "command", "terminal", "type", "wait" or "macro"`);
    }
  });
  return { steps, errors };
}

/** Names of macros reachable from `name` that call back into it (a loop), if any. */
export function findCycle(name: string, macros: Record<string, unknown>): string[] | undefined {
  const path: string[] = [];
  const visit = (n: string): string[] | undefined => {
    if (path.includes(n)) {
      return [...path.slice(path.indexOf(n)), n];
    }
    path.push(n);
    for (const s of parseMacro(macros[n]).steps) {
      if (s.kind === 'macro') {
        const c = visit(s.name);
        if (c) {
          return c;
        }
      }
    }
    path.pop();
    return undefined;
  };
  return visit(name);
}

export function describeStep(s: MacroStep): string {
  switch (s.kind) {
    case 'command':
      return s.args === undefined ? s.command : `${s.command} ${JSON.stringify(s.args)}`;
    case 'terminal':
      return `terminal: ${s.text}`;
    case 'type':
      return `type: ${s.text}`;
    case 'wait':
      return `wait ${s.ms} ms`;
    case 'macro':
      return `macro: ${s.name}`;
  }
}
