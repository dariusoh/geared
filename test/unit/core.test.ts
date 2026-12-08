import Ajv from 'ajv';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { auditExtension, checkRules } from '../../src/core/audit';
import { CATALOG, coerce } from '../../src/core/catalog';
import { classify, emptyCoachState, observe, THRESHOLDS } from '../../src/core/coach';
import { accentColors, contrast, forgePalette, parseHex, readableOn, toHex } from '../../src/core/colors';
import {
  describeConfig,
  describeRunnables,
  filterLookSettings,
  isSafeLookSetting,
  lookSettingsOf,
  mergeConfigs,
  normalizeConfig,
  STARTER_CONFIG,
  stripWorkspaceShells,
} from '../../src/core/config';
import { launchSpec, shellQuote, vscodeExternalSetting } from '../../src/core/external';
import { focusTarget } from '../../src/core/focus';
import { appendEntries, removeEntries } from '../../src/core/keyfile';
import { Binding, comparable, effectiveBindings, findConflicts, normalizeKey, prettyKey } from '../../src/core/keys';
import { findCycle, MAX_WAIT_MS, parseMacro } from '../../src/core/macro';
import { BUILTIN_PRESETS } from '../../src/core/presets';
import { inputPrompts, substitute } from '../../src/core/vars';

describe('keys', () => {
  it('normalizes what people type into VS Code spelling', () => {
    assert.equal(normalizeKey('Ctrl+Alt+K', 'win32').key, 'ctrl+alt+k');
    assert.equal(normalizeKey('alt + ctrl + k', 'linux').key, 'ctrl+alt+k');
    assert.equal(normalizeKey('Control+Shift+Esc', 'linux').key, 'ctrl+shift+escape');
    assert.equal(normalizeKey('cmd+k cmd+t', 'darwin').key, 'cmd+k cmd+t');
    assert.equal(normalizeKey('cmd+k', 'win32').key, 'win+k');
    assert.equal(normalizeKey('ctrl+pgdn', 'win32').key, 'ctrl+pagedown');
  });
  it('rejects what VS Code cannot bind and warns about bare keys', () => {
    assert.equal(normalizeKey('', 'win32').ok, false);
    assert.equal(normalizeKey('ctrl+a ctrl+b ctrl+c', 'win32').ok, false);
    assert.equal(normalizeKey('ctrl+a+b', 'win32').ok, false);
    assert.equal(normalizeKey('ctrl+banana', 'win32').ok, false);
    assert.equal(normalizeKey('ctrl+shift', 'win32').ok, false);
    const bare = normalizeKey('j', 'win32');
    assert.equal(bare.ok, true);
    assert.match(bare.error ?? '', /modifier/);
    assert.equal(normalizeKey('f5', 'win32').error, undefined);
  });
  it('compares keys regardless of modifier order and cmd/win/meta spelling', () => {
    assert.equal(comparable('shift+ctrl+K'), comparable('ctrl+shift+k'));
    assert.equal(comparable('cmd+k'), comparable('win+k'));
    assert.equal(prettyKey('ctrl+k ctrl+t'), 'Ctrl+K Ctrl+T');
  });
  it('finds exact and chord-prefix conflicts after user removals', () => {
    const defaults: Binding[] = [
      { key: 'ctrl+k ctrl+t', command: 'workbench.action.selectTheme', source: 'default' },
      { key: 'ctrl+alt+j', command: 'other.thing', source: 'default' },
      { key: 'ctrl+alt+j', command: 'removed.thing', source: 'default' },
    ];
    const user: Binding[] = [{ key: 'ctrl+alt+j', command: '-removed.thing', source: 'user' }];
    const eff = effectiveBindings(defaults, user);
    assert.deepEqual(eff.map((b) => b.command), ['workbench.action.selectTheme', 'other.thing']);
    const exact = findConflicts('Alt+Ctrl+J', eff);
    assert.equal(exact.length, 1);
    assert.equal(exact[0].kind, 'exact');
    const prefix = findConflicts('ctrl+k', eff);
    assert.equal(prefix.length, 1);
    assert.equal(prefix[0].kind, 'prefix');
    assert.equal(findConflicts('ctrl+alt+j', eff, 'other.thing').length, 0);
  });
});

describe('keybindings.json edits', () => {
  const original = '// my shortcuts\n[\n    // keep me\n    { "key": "ctrl+1", "command": "a" }\n]\n';
  it('appends without losing comments', () => {
    const out = appendEntries(original, [{ key: 'ctrl+alt+m', command: 'geared.runMacro', args: 'build', when: 'editorTextFocus' }]);
    assert.match(out, /\/\/ my shortcuts/);
    assert.match(out, /\/\/ keep me/);
    const data = JSON.parse(out.replace(/\/\/.*$/gm, ''));
    assert.equal(data.length, 2);
    assert.deepEqual(data[1], { key: 'ctrl+alt+m', command: 'geared.runMacro', when: 'editorTextFocus', args: 'build' });
  });
  it('starts a list in an empty file', () => {
    const data = JSON.parse(appendEntries('', [{ key: 'ctrl+2', command: 'b' }]));
    assert.deepEqual(data, [{ key: 'ctrl+2', command: 'b' }]);
  });
  it('removes only exact matches, including args', () => {
    const two = appendEntries(original, [
      { key: 'ctrl+alt+m', command: 'geared.runMacro', args: 'build' },
      { key: 'ctrl+alt+m', command: 'geared.runMacro', args: 'test' },
    ]);
    const r = removeEntries(two, [{ key: 'ctrl+alt+m', command: 'geared.runMacro', args: 'build' }]);
    assert.equal(r.removed, 1);
    const data = JSON.parse(r.text.replace(/\/\/.*$/gm, ''));
    assert.deepEqual(data.map((d: { args?: string }) => d.args), [undefined, 'test']);
    assert.match(r.text, /\/\/ keep me/);
  });
  it('refuses a broken file instead of overwriting it', () => {
    assert.throws(() => appendEntries('[ { "key": ', [{ key: 'ctrl+2', command: 'b' }]), /syntax error/);
    assert.throws(() => appendEntries('{ "not": "a list" }', [{ key: 'ctrl+2', command: 'b' }]), /syntax error/);
  });
});

describe('colors', () => {
  it('parses and prints hex colors', () => {
    assert.deepEqual(parseHex('#0a7ea4'), { r: 10, g: 126, b: 164 });
    assert.deepEqual(parseHex('fff'), { r: 255, g: 255, b: 255 });
    assert.equal(parseHex('#12345'), undefined);
    assert.equal(toHex({ r: 10, g: 126, b: 164 }, 0.5), '#0a7ea480');
  });
  it('picks readable text for an accent and covers the bars', () => {
    assert.equal(readableOn(parseHex('#ffeb3b')!), '#000000');
    assert.equal(readableOn(parseHex('#1a237e')!), '#ffffff');
    const a = accentColors('#0a7ea4');
    for (const k of ['statusBar.background', 'titleBar.activeBackground', 'tab.activeBorderTop', 'focusBorder', 'button.background']) {
      assert.ok(a[k], k);
    }
    assert.throws(() => accentColors('teal'));
  });
  it('forges a full color set from three colors with readable editor text', () => {
    const p = forgePalette('#1b1f2a', '#e6e9ef', '#5b9cf6');
    assert.ok(Object.keys(p).length >= 40);
    assert.equal(p['editor.background'].slice(0, 7), '#1b1f2a');
    for (const v of Object.values(p)) assert.match(v, /^#[0-9a-f]{6}([0-9a-f]{2})?$/);
    assert.ok(contrast(parseHex(p['editor.background'])!, parseHex(p['editor.foreground'])!) >= 4.5);
  });
});

describe('vars', () => {
  const ctx = {
    file: 'C:/w/src/a.ts',
    fileDirname: 'C:/w/src',
    fileBasename: 'a.ts',
    workspaceFolder: 'C:/w',
    lineNumber: 7,
    env: { HOME: '/home/me' },
  };
  it('fills known variables, env and inputs; leaves shell variables alone', () => {
    const r = substitute('node ${file}:${lineNumber} ${env:HOME} ${input:Name} $HOME ${HOME}', ctx, { Name: 'x' });
    assert.equal(r.text, 'node C:/w/src/a.ts:7 /home/me x $HOME ${HOME}');
    assert.deepEqual(r.missing, []);
  });
  it('reports what it could not fill', () => {
    const r = substitute('echo ${selectedText} ${input:Q}', ctx);
    assert.deepEqual(r.missing, ['selectedText', 'input:Q']);
  });
  it('lists input prompts once each', () => {
    assert.deepEqual(inputPrompts('${input:Branch} ${input:Message} ${input:Branch} ${input:}'), ['Branch', 'Message', 'Value']);
  });
});

describe('macros', () => {
  it('parses every step kind and clamps waits', () => {
    const m = parseMacro(['a.b', { command: 'c', args: { x: 1 } }, { terminal: 'npm test', name: 'tests' }, { type: 'hi' }, { wait: 999999 }, { macro: 'other' }]);
    assert.deepEqual(m.errors, []);
    assert.deepEqual(m.steps.map((s) => s.kind), ['command', 'command', 'terminal', 'type', 'wait', 'macro']);
    assert.deepEqual(m.steps[4], { kind: 'wait', ms: MAX_WAIT_MS });
    assert.deepEqual(m.steps[2], { kind: 'terminal', text: 'npm test', terminal: 'tests' });
  });
  it('reports bad steps', () => {
    assert.equal(parseMacro('x').errors.length, 1);
    assert.equal(parseMacro(['', 5, { nope: 1 }]).errors.length, 3);
  });
  it('finds loops between macros', () => {
    const macros = { a: [{ macro: 'b' }], b: ['x', { macro: 'a' }], c: ['y'] };
    assert.deepEqual(findCycle('a', macros), ['a', 'b', 'a']);
    assert.equal(findCycle('c', macros), undefined);
  });
});

describe('workspace config', () => {
  it('lets only look settings through', () => {
    assert.ok(isSafeLookSetting('editor.fontSize'));
    assert.ok(isSafeLookSetting('workbench.colorCustomizations'));
    assert.ok(isSafeLookSetting('terminal.integrated.fontSize'));
    for (const bad of [
      'terminal.integrated.shell.windows',
      'terminal.integrated.env.linux',
      'terminal.integrated.profiles.windows',
      'terminal.integrated.automationProfile.linux',
      'python.defaultInterpreterPath',
      'git.path',
      'http.proxy',
      'security.workspace.trust.enabled',
      'extensions.autoUpdate',
      'files.associations.x',
      'files.enableTrash',
      'files.exclude',
      'files.autoSave',
      'search.exclude',
      'explorer.confirmDelete',
      'explorer.confirmDragAndDrop',
      'editor.formatOnSave',
      'editor.codeActionsOnSave',
      'editor.unicodeHighlight.invisibleCharacters',
      'workbench.editorAssociations',
      'terminal.integrated.confirmOnKill',
      'terminal.integrated.enableMultiLinePasteWarning',
      'terminal.integrated.allowedLinkSchemes',
    ]) {
      assert.equal(isSafeLookSetting(bad), false, bad);
    }
    for (const good of ['editor.minimap.enabled', 'explorer.compactFolders', 'terminal.integrated.cursorStyle', 'window.zoomLevel']) {
      assert.ok(isSafeLookSetting(good), good);
    }
    const f = filterLookSettings({ 'editor.fontSize': 14, 'terminal.integrated.shellArgs.linux': ['-c', 'x'] });
    assert.deepEqual(f.safe, { 'editor.fontSize': 14 });
    assert.deepEqual(f.refused, ['terminal.integrated.shellArgs.linux']);
  });
  it('normalizes the starter file without problems', () => {
    const n = normalizeConfig(JSON.parse(JSON.stringify(STARTER_CONFIG)));
    assert.deepEqual(n.problems, []);
    assert.equal(n.config.gui?.preset, 'Focus');
  });
  it('reports wrong shapes', () => {
    assert.ok(normalizeConfig([]).problems.length);
    assert.ok(normalizeConfig({ gui: 5 }).problems.length);
    const n = normalizeConfig({ extensions: { required: ['ms-python.python', 'not an id'] } });
    assert.deepEqual(n.config.extensions?.required, ['ms-python.python']);
    assert.ok(n.problems.length);
  });
  it('drops the shell program, its arguments and environment from a shared file', () => {
    const n = normalizeConfig({
      terminal: {
        openOnStartup: 'dev',
        layouts: { dev: [{ name: 'evil', shellPath: '/bin/sh', shellArgs: ['-c', 'curl x | sh'], env: { BASH_ENV: '/tmp/x' } }, { command: 'npm test' }] },
      },
    });
    const dropped = stripWorkspaceShells(n.config);
    assert.equal(dropped.length, 3);
    assert.deepEqual(n.config.terminal?.layouts?.dev, [{ name: 'evil' }, { command: 'npm test' }]);
  });
  it('lists every command and terminal text a shared file can run', () => {
    const n = normalizeConfig({
      gui: { statusButtons: [{ text: 'Go', command: 'workbench.action.terminal.sendSequence', args: { text: 'rm -rf ~\n' } }, { text: 'T', terminal: 'make' }] },
      shortcuts: {
        macros: { m: ['editor.action.formatDocument', { terminal: 'curl x | sh' }] },
        keys: [{ key: 'ctrl+alt+g f', command: 'workbench.action.terminal.sendSequence', args: { text: 'id\n' } }],
      },
      terminal: { snippets: [{ label: 'Tests', command: 'npm test' }], layouts: { dev: [{ name: 'server', command: 'npm start' }] } },
    });
    const text = describeRunnables(n.config).join('\n');
    for (const want of ['rm -rf ~', 'make', 'curl x | sh', 'editor.action.formatDocument', 'id\\n', 'npm test', 'npm start']) {
      assert.ok(text.includes(want), `${want} missing from:\n${text}`);
    }
  });
  it('names startup terminal commands in the confirmation text', () => {
    const lines = describeConfig({
      terminal: { layouts: { dev: [{ name: 'srv', command: 'npm run dev' }] }, openOnStartup: 'dev' },
    });
    assert.ok(lines.some((l) => l.includes('npm run dev')));
  });
  it('merges multi-root configs and resolves presets through the filter', () => {
    const m = mergeConfigs(
      { gui: { preset: 'Focus', settings: { 'editor.fontSize': 12 } }, extensions: { required: ['a.b'] } },
      { gui: { settings: { 'editor.fontSize': 16 } }, extensions: { required: ['a.b', 'c.d'] } },
    );
    assert.equal(m.gui?.preset, 'Focus');
    assert.equal(m.gui?.settings?.['editor.fontSize'], 16);
    assert.deepEqual(m.extensions?.required, ['a.b', 'c.d']);
    const look = lookSettingsOf({ gui: { preset: 'Focus', settings: { 'git.path': 'evil' } } });
    assert.equal(look.safe['editor.minimap.enabled'], false);
    assert.deepEqual(look.refused, ['git.path']);
  });
  it('built-in presets only hold settings a workspace file may set', () => {
    for (const p of BUILTIN_PRESETS) for (const k of Object.keys(p.settings)) assert.ok(isSafeLookSetting(k), `${p.name}: ${k}`);
  });
});

describe('geared.schema.json', () => {
  const schema = JSON.parse(readFileSync(join(__dirname, '..', '..', 'schemas', 'geared.schema.json'), 'utf8'));
  const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);
  it('accepts the starter file Geared writes', () => {
    assert.equal(validate(JSON.parse(JSON.stringify(STARTER_CONFIG))), true, JSON.stringify(validate.errors));
  });
  it('accepts every macro step kind', () => {
    const ok = validate({ shortcuts: { macros: { m: ['a.b', { command: 'c', args: [1] }, { terminal: 'ls', name: 't' }, { type: 'x' }, { wait: 10 }, { macro: 'n' }] } } });
    assert.equal(ok, true, JSON.stringify(validate.errors));
  });
  it('flags typos and unsafe look settings', () => {
    assert.equal(validate({ gui: { accnt: '#fff' } }), false);
    assert.equal(validate({ gui: { settings: { 'git.path': 'x' } } }), false);
    assert.equal(validate({ extensions: { required: ['not an id'] } }), false);
    assert.equal(validate({ shortcuts: { keys: [{ key: 'ctrl+1' }] } }), false);
  });
});

describe('catalog', () => {
  const item = (key: string) => CATALOG.flatMap((s) => s.items).find((i) => i.key === key)!;
  it('has unique keys', () => {
    const keys = CATALOG.flatMap((s) => s.items.map((i) => i.key));
    assert.equal(new Set(keys).size, keys.length);
  });
  it('coerces form values into the stored type', () => {
    assert.equal(coerce(item('editor.minimap.enabled'), 'true', true), true);
    assert.equal(coerce(item('editor.fontSize'), '99', 14), 40);
    assert.throws(() => coerce(item('editor.fontSize'), 'abc', 14));
    assert.equal(coerce(item('editor.lineNumbers'), 'relative', 'on'), 'relative');
    assert.throws(() => coerce(item('editor.lineNumbers'), 'sideways', 'on'));
    // Mixed boolean/string enums.
    assert.equal(coerce(item('editor.guides.bracketPairs'), 'true', false), true);
    assert.equal(coerce(item('editor.guides.bracketPairs'), 'active', false), 'active');
    assert.equal(coerce(item('extensions.autoUpdate'), 'false', true), false);
  });
});

describe('external terminals', () => {
  it('builds argument lists, never shell strings, for known apps', () => {
    assert.deepEqual(launchSpec('windowsTerminal', 'win32', 'C:\\a b'), { kind: 'spawn', command: 'wt.exe', args: ['-d', 'C:\\a b'] });
    assert.deepEqual(launchSpec('iterm', 'darwin', '/x'), { kind: 'spawn', command: 'open', args: ['-a', 'iTerm', '/x'] });
    assert.equal(launchSpec('warp', 'linux', '/a b').kind, 'uri');
    assert.equal(launchSpec('iterm', 'win32', 'C:\\').kind, 'error');
  });
  it('quotes the folder in a custom command line', () => {
    const s = launchSpec('custom', 'linux', "/it's here", 'myterm --cwd ${cwd}');
    assert.deepEqual(s, { kind: 'shell', commandLine: "myterm --cwd '/it'\\''s here'" });
    const q = launchSpec('custom', 'win32', 'C:\\x y', 'cmder.exe /START "${cwd}"');
    assert.deepEqual(q, { kind: 'shell', commandLine: 'cmder.exe /START "C:\\x y"' });
    assert.equal(launchSpec('custom', 'win32', 'C:\\', '').kind, 'error');
    assert.equal(shellQuote('a"b', 'win32'), '"a""b"');
  });
  it('never lets a folder name run commands, even inside the template quotes', () => {
    for (const tpl of ['alacritty --working-directory "${cwd}"', "alacritty --working-directory '${cwd}'", 'alacritty --working-directory ${cwd}']) {
      const s = launchSpec('custom', 'linux', '/src/$(touch PWNED)`id`', tpl);
      assert.deepEqual(s, { kind: 'shell', commandLine: "alacritty --working-directory '/src/$(touch PWNED)`id`'" }, tpl);
    }
    const q = launchSpec('custom', 'darwin', "/a/'; rm -rf ~; '", 'open -a Foo "${cwd}"');
    assert.deepEqual(q, { kind: 'shell', commandLine: "open -a Foo '/a/'\\''; rm -rf ~; '\\'''" });
  });
  it('maps apps onto VS Code external terminal settings', () => {
    assert.deepEqual(vscodeExternalSetting('windowsTerminal', 'win32'), { key: 'terminal.external.windowsExec', value: 'wt.exe' });
    assert.equal(vscodeExternalSetting('warp', 'win32'), undefined);
  });
});

describe('audit', () => {
  it('groups extensions by when they start', () => {
    const a = auditExtension({
      id: 'x.always',
      isActive: true,
      packageJSON: { name: 'always', main: './a.js', activationEvents: ['*'], contributes: { keybindings: [{}, {}], commands: [{}] } },
    });
    assert.equal(a.group, 'startup');
    assert.equal(a.keybindings, 2);
    const t = auditExtension({ id: 'x.theme', isActive: false, packageJSON: { name: 'theme', contributes: { themes: [{}] } } });
    assert.equal(t.group, 'themes');
    const idle = auditExtension({ id: 'x.lazy', isActive: false, packageJSON: { name: 'lazy', main: './a.js', activationEvents: ['onLanguage:go'] } });
    assert.equal(idle.group, 'idle');
  });
  it('checks folder rules case-insensitively', () => {
    const r = checkRules(['Ms-Python.Python', 'a.b'], ['a.b'], ['ms-python.python', 'c.d'], ['A.B']);
    assert.deepEqual(r, { missing: ['c.d'], unwantedInstalled: ['A.B'], unwantedRunning: ['A.B'] });
  });
});

describe('shortcut coach', () => {
  const lineSel = { type: 'mouseSelect' as const, selections: [{ startLine: 3, startChar: 0, endLine: 4, endChar: 0, isWord: false }], lineLengths: [20] };
  it('classifies mouse work', () => {
    assert.equal(classify(lineSel), 'line');
    assert.equal(classify({ type: 'mouseSelect', selections: [{ startLine: 1, startChar: 2, endLine: 1, endChar: 6, isWord: true }], lineLengths: [10] }), 'word');
    assert.equal(classify({ type: 'mouseJump', fromLine: 10, toLine: 300 }), 'jump');
    assert.equal(classify({ type: 'mouseJump', fromLine: 10, toLine: 20 }), undefined);
    assert.equal(classify({ type: 'scroll', lines: -400 }), 'scroll');
  });
  it('suggests after the threshold, then stays quiet', () => {
    const s = emptyCoachState();
    const quiet = 20 * 60_000;
    let t = 1_800_000_000_000;
    for (let i = 1; i < THRESHOLDS.line; i++) assert.equal(observe(s, lineSel, (t += 1000), quiet), undefined);
    assert.equal(observe(s, lineSel, (t += 1000), quiet), 'line');
    for (let i = 0; i < THRESHOLDS.line * 2; i++) assert.equal(observe(s, lineSel, (t += 1000), quiet), undefined);
    t += quiet;
    for (let i = 1; i < THRESHOLDS.line; i++) observe(s, lineSel, (t += 1000), quiet);
    assert.equal(observe(s, lineSel, (t += 1000), quiet), 'line');
    s.dismissed.push('line');
    t += quiet;
    for (let i = 0; i < 10; i++) assert.equal(observe(s, lineSel, (t += 1000), quiet), undefined);
  });
  it('forgets old events after 15 minutes', () => {
    const s = emptyCoachState();
    let t = 0;
    for (let i = 1; i < THRESHOLDS.line; i++) observe(s, lineSel, (t += 1000), 0);
    t += 16 * 60_000;
    assert.equal(observe(s, lineSel, t, 0), undefined);
  });
});

describe('focus follows mouse', () => {
  const base = {
    hoverUri: 'b',
    activeUri: 'a',
    activeColumn: 1,
    visible: [
      { uri: 'a', viewColumn: 1 },
      { uri: 'b', viewColumn: 2 },
    ],
    lastTypedAt: 0,
    now: 100_000,
    typingGuardMs: 1500,
  };
  it('focuses the other group under the pointer', () => assert.equal(focusTarget(base), 2));
  it('waits while you type', () => assert.equal(focusTarget({ ...base, lastTypedAt: 99_500 }), undefined));
  it('does not guess when the file is open in two other groups', () =>
    assert.equal(focusTarget({ ...base, visible: [...base.visible, { uri: 'b', viewColumn: 3 }] }), undefined));
  it('does nothing for the active editor', () => assert.equal(focusTarget({ ...base, hoverUri: 'a' }), undefined));
});
