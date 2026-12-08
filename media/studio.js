// Geared Studio page. Renders what the extension sends and posts changes back; it never touches settings itself.
(function () {
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');
  let state = null;
  let filter = (vscode.getState() || {}).filter || '';
  let forge = (vscode.getState() || {}).forge || { bg: '#1b1f2a', fg: '#e6e9ef', accent: '#5b9cf6' };

  const send = (msg) => vscode.postMessage(msg);
  const save = () => vscode.setState({ filter, forge });

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'bg') e.style.backgroundColor = v;
      else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      e.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return e;
  }

  const button = (text, onclick, cls, title) => el('button', { class: cls || 'btn', onclick, title, type: 'button' }, text);
  const run = (command) => () => send({ type: 'run', command });

  function header() {
    const s = state;
    return el(
      'header',
      { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'gear', 'aria-hidden': 'true' }, '⚙'), el('h1', { text: 'Geared Studio' })),
      el(
        'div',
        { class: 'scope', role: 'radiogroup', 'aria-label': 'Where changes apply' },
        el('span', { class: 'muted', text: 'Changes apply to:' }),
        button('Everywhere', () => send({ type: 'scope', scope: 'global' }), s.scope === 'global' ? 'chip on' : 'chip'),
        button(
          'This folder',
          () => send({ type: 'scope', scope: 'workspace' }),
          s.scope === 'workspace' ? 'chip on' : 'chip',
          s.hasFolder ? 'Writes .vscode/settings.json' : 'Open a folder first',
        ),
      ),
      el(
        'div',
        { class: 'tools' },
        el('input', {
          class: 'search',
          type: 'search',
          placeholder: 'Find a setting…',
          value: filter,
          'aria-label': 'Find a setting',
          oninput: (e) => {
            filter = e.target.value;
            save();
            renderSections();
          },
        }),
        button(`Undo${s.undoCount ? ' (' + s.undoCount + ')' : ''}`, () => send({ type: 'undo' }), 'btn', 'Undo the last Geared change (Ctrl+Alt+G Z)'),
        button(s.plan.label, run('geared.showPlan'), s.plan.pro ? 'plan pro' : 'plan'),
      ),
    );
  }

  function layouts() {
    return el(
      'section',
      { class: 'card' },
      el('h2', { text: 'Layout presets' }),
      el('p', { class: 'muted', text: 'One click changes many settings at once. Every change can be undone.' }),
      el(
        'div',
        { class: 'presets' },
        state.layouts.map((l) =>
          el(
            'button',
            { class: 'preset', type: 'button', onclick: () => send({ type: 'layout', name: l.name }), title: l.detail },
            el('strong', { text: l.name }),
            el('span', { class: 'muted', text: l.own ? 'yours · ' + l.detail : l.detail }),
          ),
        ),
        el(
          'button',
          { class: 'preset add', type: 'button', onclick: () => send({ type: 'saveLayout' }) },
          el('strong', { text: '+ Save current' }),
          el('span', { class: 'muted', text: 'as a layout of your own' }),
        ),
      ),
    );
  }

  function colors() {
    let custom = '#0a7ea4';
    const forgeInputs = ['bg', 'fg', 'accent'].map((k) =>
      el(
        'label',
        { class: 'colorfield' },
        el('span', { text: { bg: 'Background', fg: 'Text', accent: 'Accent' }[k] }),
        el('input', {
          type: 'color',
          value: forge[k],
          oninput: (e) => {
            forge[k] = e.target.value;
            save();
            paintPreview();
          },
        }),
      ),
    );
    const preview = el(
      'div',
      { class: 'preview', 'aria-hidden': 'true' },
      el('div', { class: 'pv-bar' }),
      el('div', { class: 'pv-body' }, el('span', { class: 'pv-k', text: 'const ' }), el('span', { class: 'pv-t', text: 'geared = true;' })),
      el('div', { class: 'pv-status' }),
    );
    function paintPreview() {
      preview.style.backgroundColor = forge.bg;
      preview.style.color = forge.fg;
      preview.querySelector('.pv-bar').style.backgroundColor = forge.accent;
      preview.querySelector('.pv-status').style.backgroundColor = forge.accent;
      preview.querySelector('.pv-k').style.color = forge.accent;
    }
    paintPreview();
    return el(
      'section',
      { class: 'card two' },
      el(
        'div',
        {},
        el('h2', { text: 'Accent color' }),
        el('p', { class: 'muted', text: 'Status bar, badges, buttons, focus rings and the active tab line, on top of any theme.' }),
        el(
          'div',
          { class: 'swatches' },
          state.swatches.map((s) => el('button', { class: 'swatch', type: 'button', bg: s.hex, title: s.label + ' ' + s.hex, 'aria-label': s.label, onclick: () => send({ type: 'accent', hex: s.hex }) })),
          el('input', { type: 'color', value: custom, 'aria-label': 'Custom accent', oninput: (e) => (custom = e.target.value) }),
          button('Use', () => send({ type: 'accent', hex: custom })),
          button('Clear', () => send({ type: 'clearAccent' }), 'btn ghost'),
        ),
      ),
      el(
        'div',
        {},
        el('h2', {}, 'Theme Forge ', state.plan.pro ? null : el('span', { class: 'badge', text: 'Pro' })),
        el('p', { class: 'muted', text: 'Three colors in, a whole matching color set out: editor, side bar, tabs, terminal, lists.' }),
        el('div', { class: 'forge' }, forgeInputs, preview),
        el(
          'div',
          { class: 'row' },
          button('Apply', () => send({ type: 'forge', ...forge })),
          button('Clear', () => send({ type: 'clearForge' }), 'btn ghost'),
        ),
      ),
    );
  }

  function control(item) {
    const set = (value) => send({ type: 'set', key: item.key, value });
    const id = 'c-' + item.key.replace(/[^a-z0-9]/gi, '-');
    if (item.type === 'bool') {
      return el('input', { id, type: 'checkbox', checked: item.value === true, onchange: (e) => set(e.target.checked) });
    }
    if (item.type === 'enum') {
      const cur = String(item.value);
      return el(
        'select',
        { id, onchange: (e) => set(e.target.value) },
        (item.options || []).map((o) => el('option', { value: o, selected: o === cur }, o)),
        (item.options || []).includes(cur) ? null : el('option', { value: cur, selected: true }, cur + ' (current)'),
      );
    }
    if (item.type === 'number') {
      return el('input', {
        id,
        type: 'number',
        value: item.value,
        min: item.min,
        max: item.max,
        step: item.step || 1,
        onchange: (e) => e.target.value !== '' && set(Number(e.target.value)),
      });
    }
    return el('input', { id, type: 'text', value: item.value == null ? '' : String(item.value), onchange: (e) => set(e.target.value) });
  }

  let sectionsHost = null;
  function renderSections() {
    if (!sectionsHost) return;
    sectionsHost.replaceChildren();
    const q = filter.trim().toLowerCase();
    for (const s of state.sections) {
      const items = s.items.filter((i) => !q || i.label.toLowerCase().includes(q) || i.key.toLowerCase().includes(q));
      if (!items.length) continue;
      sectionsHost.append(
        el(
          'section',
          { class: 'card' },
          el('h2', { text: s.title }),
          el('p', { class: 'muted', text: s.intro }),
          el(
            'div',
            { class: 'grid' },
            items.map((i) =>
              el(
                'div',
                { class: 'item' + (i.setHere ? ' changed' : '') },
                el(
                  'label',
                  { for: 'c-' + i.key.replace(/[^a-z0-9]/gi, '-') },
                  el('span', { class: 'label', text: i.label }),
                  el('code', { class: 'key', text: i.key }),
                  i.hint ? el('span', { class: 'hint', text: i.hint }) : null,
                  i.restart ? el('span', { class: 'hint', text: 'Takes effect after a restart.' }) : null,
                ),
                el(
                  'div',
                  { class: 'ctl' },
                  control(i),
                  i.setHere ? button('↺', () => send({ type: 'reset', key: i.key }), 'icon', 'Back to the default') : null,
                ),
              ),
            ),
          ),
        ),
      );
    }
    if (!sectionsHost.childElementCount) {
      sectionsHost.append(el('p', { class: 'muted', text: 'No setting matches "' + filter + '".' }));
    }
  }

  function more() {
    const group = (title, items) =>
      el('div', { class: 'more' }, el('h3', { text: title }), items.map(([label, cmd]) => button(label, run(cmd), 'link')));
    return el(
      'section',
      { class: 'card more-grid' },
      group('Shortcuts', [
        ['New macro', 'geared.newMacro'],
        ['Add a shortcut', 'geared.addShortcut'],
        ['Install a keymap', 'geared.installKeymap'],
        ['Shortcut Coach tips', 'geared.coachTips'],
      ]),
      group('Terminal', [
        ['Open a terminal layout', 'geared.openTerminalLayout'],
        ['Save open terminals', 'geared.saveTerminalLayout'],
        ['Add a snippet', 'geared.addSnippet'],
        ['Choose external terminal', 'geared.chooseExternalTerminal'],
        ['Add a status bar button', 'geared.addStatusButton'],
      ]),
      group('Extensions', [
        ['Show the Geared views', 'workbench.view.extension.geared'],
        ['Check this folder', 'geared.checkWorkspaceExtensions'],
        ['Save an extension set', 'geared.saveExtensionSet'],
        ['Install a set', 'geared.installExtensionSet'],
      ]),
      group('Share', [
        ['Create .vscode/geared.json', 'geared.createWorkspaceConfig'],
        ['Export my setup', 'geared.exportSetup'],
        ['Import a setup', 'geared.importSetup'],
        ['Focus follows mouse on/off', 'geared.toggleFocusFollowsMouse'],
      ]),
    );
  }

  function render() {
    const focused = document.activeElement && document.activeElement.id;
    const searchHadFocus = document.activeElement && document.activeElement.classList.contains('search');
    sectionsHost = el('div', { class: 'sections' });
    app.replaceChildren(header(), layouts(), colors(), sectionsHost, more());
    renderSections();
    if (searchHadFocus) {
      const s = app.querySelector('.search');
      s.focus();
      s.setSelectionRange(s.value.length, s.value.length);
    } else if (focused) {
      const f = document.getElementById(focused);
      if (f) f.focus();
    }
  }

  window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'state') {
      state = e.data;
      render();
    }
  });
  send({ type: 'ready' });
})();
