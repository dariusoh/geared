// Reading and editing the user's keybindings.json (the active profile's) through VS Code.
import { parse } from 'jsonc-parser';
import * as vscode from 'vscode';
import { appendEntries, KeyEntry, parseList, removeEntries } from '../core/keyfile';
import { Binding, bindingsFromJson } from '../core/keys';

export type { KeyEntry };

const DEFAULTS_URI = 'vscode://defaultsettings/keybindings.json';

let defaultsCache: Binding[] | undefined;

export function clearDefaultsCache(): void {
  defaultsCache = undefined;
}

/** Every default binding, including those that installed extensions add, as VS Code lists them. */
export async function defaultBindings(): Promise<Binding[]> {
  if (!defaultsCache) {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.parse(DEFAULTS_URI));
    defaultsCache = bindingsFromJson(parse(doc.getText(), [], { allowTrailingComma: true }), 'default');
  }
  return defaultsCache;
}

/** Opens the user's keybindings.json and returns its document. */
export async function openUserKeybindings(): Promise<vscode.TextDocument> {
  await vscode.commands.executeCommand('workbench.action.openGlobalKeybindingsFile');
  const doc = vscode.window.activeTextEditor?.document;
  if (!doc || !/keybindings\.json$/i.test(doc.uri.path)) {
    throw new Error('Could not open keybindings.json');
  }
  return doc;
}

export function userBindingsFrom(doc: vscode.TextDocument): Binding[] {
  return bindingsFromJson(parseList(doc.getText()), 'user');
}

async function replaceAll(doc: vscode.TextDocument, text: string): Promise<void> {
  const edit = new vscode.WorkspaceEdit();
  edit.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), text);
  if (!(await vscode.workspace.applyEdit(edit))) {
    throw new Error('VS Code refused the edit to keybindings.json');
  }
  await doc.save();
}

export async function addBindings(entries: KeyEntry[]): Promise<void> {
  const doc = await openUserKeybindings();
  await replaceAll(doc, appendEntries(doc.getText(), entries));
}

export async function removeBindings(entries: KeyEntry[]): Promise<number> {
  const doc = await openUserKeybindings();
  const r = removeEntries(doc.getText(), entries);
  if (r.removed) {
    await replaceAll(doc, r.text);
  }
  return r.removed;
}
