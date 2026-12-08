// ${variable} substitution for terminal snippets and macro steps.

export interface VarContext {
  file?: string;
  fileDirname?: string;
  fileBasename?: string;
  fileBasenameNoExtension?: string;
  fileExtname?: string;
  workspaceFolder?: string;
  workspaceFolderBasename?: string;
  selectedText?: string;
  lineNumber?: number;
  env?: Record<string, string | undefined>;
}

const INPUT_RE = /\$\{input:([^}]*)\}/g;

/** The prompts a template asks for, in order of first appearance, without duplicates. */
export function inputPrompts(template: string): string[] {
  const seen: string[] = [];
  for (const m of template.matchAll(INPUT_RE)) {
    const p = m[1].trim() || 'Value';
    if (!seen.includes(p)) {
      seen.push(p);
    }
  }
  return seen;
}

export interface SubstResult {
  text: string;
  /** Variables the template used but the context could not fill. */
  missing: string[];
}

/**
 * Replace ${file}, ${workspaceFolder}, ${env:NAME}, ${input:Prompt} and friends.
 * Unknown ${...} stay as written so shell syntax such as ${HOME} in bash still works.
 */
export function substitute(template: string, ctx: VarContext, inputs: Record<string, string> = {}): SubstResult {
  const missing: string[] = [];
  const text = template.replace(/\$\{([^}]+)\}/g, (whole, name: string) => {
    if (name.startsWith('input:')) {
      const p = name.slice(6).trim() || 'Value';
      if (p in inputs) {
        return inputs[p];
      }
      missing.push(name);
      return whole;
    }
    if (name.startsWith('env:')) {
      const v = ctx.env?.[name.slice(4)];
      return v ?? '';
    }
    const known: Record<string, string | number | undefined> = {
      file: ctx.file,
      fileDirname: ctx.fileDirname,
      fileBasename: ctx.fileBasename,
      fileBasenameNoExtension: ctx.fileBasenameNoExtension,
      fileExtname: ctx.fileExtname,
      workspaceFolder: ctx.workspaceFolder,
      workspaceFolderBasename: ctx.workspaceFolderBasename,
      selectedText: ctx.selectedText,
      lineNumber: ctx.lineNumber,
    };
    if (name in known) {
      const v = known[name];
      if (v === undefined || v === '') {
        missing.push(name);
        return '';
      }
      return String(v);
    }
    return whole;
  });
  return { text, missing };
}
