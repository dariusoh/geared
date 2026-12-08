# Geared

**Customize VS Code from one place: its look, your shortcuts, your terminals and your extensions.**

![Geared Layout Presets and Theme Forge demo](https://raw.githubusercontent.com/dariusoh/geared/main/site/demos/theme-forge-and-presets.gif)

![Geared Studio, Conflict-Checked Shortcuts and Shortcut Coach demo](https://raw.githubusercontent.com/dariusoh/geared/main/site/demos/studio-and-shortcuts.gif)

![Geared Terminal Layouts, External Terminals and Shareable Config demo](https://raw.githubusercontent.com/dariusoh/geared/main/site/demos/terminals-and-share.gif)

Geared is built for one request that VS Code users have made for nearly ten years:

> *"Users need greater customization and integration options for VS Code, particularly in terms of GUI, shortcuts, terminal, and extension management."*

That request came up in 25 posts on GitHub, Stack Overflow, DEV, Hacker News and Software Recommendations, from 2016-01-06 to 2025-02-21. About 12,000 people backed it with posts, votes and reactions, and 96% of the posts are still open. Geared answers each part of it from inside VS Code, and says plainly where the VS Code API does not allow a full answer.

| What people asked for | Where it was asked | What Geared does |
|---|---|---|
| Customize the GUI | [vscode#1833](https://github.com/microsoft/vscode/issues/1833), [#129771](https://github.com/microsoft/vscode/issues/129771), [#32579](https://github.com/microsoft/vscode/issues/32579) | **Studio**: one page for fonts, bars, tabs, cursor, minimap and zoom. **Layout presets**, an **accent color**, and **Theme Forge**, which colors the whole window from three picks. Every change can be undone. |
| Customize mouse shortcuts | [vscode#3130](https://github.com/microsoft/vscode/issues/3130) | Studio's **Mouse** section collects every mouse setting VS Code has: multi-cursor modifier, Ctrl+click behavior, wheel zoom, terminal right and middle click. |
| Suggest shortcuts to learn | [vscode#26729](https://github.com/microsoft/vscode/issues/26729) | **Shortcut Coach** notices when you select lines, words or jump around with the mouse and suggests the key that does it. It stays quiet for 20 minutes after each tip. |
| Vim or other keymaps | [vscode#114851](https://github.com/microsoft/vscode/issues/114851) | **Install a Keymap**: Vim, Emacs, JetBrains, Sublime, Visual Studio, Atom, Eclipse or Notepad++, in one pick. |
| Use another terminal | [warp#257](https://github.com/warpdotdev/warp/issues/257), [vscode#34442](https://github.com/microsoft/vscode/issues/34442) | **Open in External Terminal**: Windows Terminal, Warp, WezTerm, Alacritty, kitty, Ghostty, iTerm2, macOS Terminal, GNOME Terminal, Konsole or your own command, opened in the current folder. Plus **terminal layouts** and **snippets** for the built-in terminal. |
| Enable or disable extensions from a config file | [vscode#40239](https://github.com/microsoft/vscode/issues/40239) | `.vscode/geared.json` lists the extensions a folder needs or doesn't want. Geared installs the missing ones and points you at the unwanted ones. |
| See what extensions do | [vscode#52116](https://github.com/microsoft/vscode/issues/52116) | The **Extensions** view sorts what you have installed by when it starts (with every window, running now, waiting, themes only) and shows what each one adds. |
| Focus follows mouse | [vscode#93772](https://github.com/microsoft/vscode/issues/93772) | **Focus follows mouse** for editor groups. |

## Get started

1. Install Geared from the Marketplace, or run `code --install-extension dariusoh.geared`.
2. Press `Ctrl+Alt+G` then `S` (`Cmd+Alt+G S` on macOS) to open the Studio, or click the gear in the Activity Bar.
3. Open **Help → Welcome** and pick **Get geared** for a five-step tour.

## Look

- **Studio** (`Ctrl+Alt+G S`): one page for the settings people look for most, with search, a reset button on each line, and a switch between *Everywhere* and *Only this folder*.
- **Layout presets** (`Ctrl+Alt+G L`): Focus, Presenter, Minimal, Full IDE, Compact and Writer, plus your own saved looks.
- **Accent color**: colors the status bar, title bar, active tab, focus ring and buttons, with text that stays readable.
- **Theme Forge** *(Pro)*: pick a background, a text color and an accent; Geared fills in 40+ window colors that keep readable contrast.
- **Undo** (`Ctrl+Alt+G Z`): every change Geared makes to your settings can be taken back, the last 30 of them.

## Shortcuts

- **Macros**: chain commands, terminal text, typed text and pauses. Run them from the list (`Ctrl+Alt+G M`), a key, or a status bar button.
- **Add Shortcut** (`Ctrl+Alt+G K`): give any command or macro a key. Geared checks it against every existing binding first, including chord clashes. If the key is taken, you choose whether yours wins or the other one is removed. It writes to your keybindings.json and keeps your comments.
- **Shortcuts for one folder** *(Pro)*: keys from `.vscode/geared.json` work only while that folder is open.
- **Shortcut Coach** and **Install a Keymap**, as above.

Geared's own keys are two-step chords under `Ctrl+Alt+G` (`Cmd+Alt+G` on macOS). They are off while the terminal has focus, because VS Code uses `Ctrl+Alt+G` there to send Ctrl+G to the shell.

| Keys | Command |
|---|---|
| `Ctrl+Alt+G S` | Open Studio |
| `Ctrl+Alt+G L` | Apply Layout Preset |
| `Ctrl+Alt+G M` | Run Macro |
| `Ctrl+Alt+G K` | Add Shortcut |
| `Ctrl+Alt+G T` | Open Terminal Layout |
| `Ctrl+Alt+G N` | Send Terminal Snippet |
| `Ctrl+Alt+G X` | Open in External Terminal |
| `Ctrl+Alt+G Z` | Undo Last Look Change |

## Terminal

- **Terminal layouts** (`Ctrl+Alt+G T`): save the terminals you have open (names, colors, icons, splits, folders, start-up commands) and reopen them all in one step. One layout can open by itself when a folder opens.
- **Snippets** (`Ctrl+Alt+G N`): commands you send to a terminal from a list. `${file}`, `${workspaceFolder}`, `${lineNumber}`, `${selectedText}` and `${input:Question}` are filled in when you send one.
- **External terminals** *(Pro)* (`Ctrl+Alt+G X`): opens the current folder in the terminal app you choose.
- **Status bar buttons**: one click to run a command, a macro or terminal text.

## Extensions

- **Extensions view**: what starts with every window, what is running now, what waits until needed and what is only a theme, with the keys, commands and settings each one adds.
- **Per-folder rules**: mark an extension *recommended* or *unwanted* for this folder. Geared writes it to `.vscode/extensions.json`, which VS Code and your team already read.
- **Extension sets**: save what you have installed as a named set and install the whole set on another machine.

## Share it: `.vscode/geared.json` *(Pro)*

Put a folder's look, macros, shortcuts, terminals and extension rules in one file and commit it, so everyone who opens the folder gets the same setup. Run **Geared: Create .vscode/geared.json** to start one; VS Code checks it as you type.

```jsonc
{
  "$schema": "https://dariusoh.github.io/geared/geared.schema.json",
  "gui": { "preset": "Focus", "accent": "#0a7ea4" },
  "shortcuts": {
    "macros": { "save-and-format": ["editor.action.formatDocument", "workbench.action.files.save"] },
    "keys": [{ "key": "ctrl+alt+g f", "mac": "cmd+alt+g f", "macro": "save-and-format", "when": "editorTextFocus" }]
  },
  "terminal": {
    "layouts": { "dev": [{ "name": "server", "command": "npm run dev" }, { "name": "git", "split": true }] },
    "openOnStartup": "dev"
  },
  "extensions": { "required": ["dbaeumer.vscode-eslint"], "unwanted": ["ms-vscode.vscode-typescript-next"] }
}
```

The file is safe to open from someone else's repository:

- Geared reads it only in folders you trust (VS Code's Workspace Trust).
- It shows you what the file will change, including every command and every line of terminal text it can run, and asks before applying it. It asks again whenever the file changes.
- A config file can only change look settings. Settings that name a program, a path, a shell, an environment, a proxy or an update channel are refused, and so are settings that turn off the trash, delete confirmations, warnings or Unicode highlighting.
- A terminal in a config file can only set a `command`, which you see first. Its shell program, arguments and environment come from your own settings only.

**Export My Setup** and **Import a Setup** *(Pro)* move all of this between machines as a single file.

## Free and Pro

Everything above works for 14 days from your first start. After that:

| | Free | Pro |
|---|---|---|
| Studio, presets, accent color, undo | ✓ | ✓ |
| Shortcut Coach, keymaps, Add Shortcut | ✓ | ✓ |
| Extensions view and per-folder rules | ✓ | ✓ |
| Macros | 3 | unlimited |
| Terminal layouts | 2 | unlimited |
| Snippets | 5 | unlimited |
| Status bar buttons | 3 | unlimited |
| Saved looks / extension sets | 2 / 1 | unlimited |
| Theme Forge, external terminals, focus follows mouse | | ✓ |
| `.vscode/geared.json`, folder-only shortcuts, export and import | | ✓ |

**Pro is $1 a month or $12 a year**, paid through [GitHub Sponsors](https://github.com/sponsors/dariusoh). Choose the **$1 a month** tier or the **$12 one-time (one year)** tier. Then run **Geared: Activate Pro** and sign in with the same GitHub account. Geared checks the sponsorship with GitHub, again every 12 hours, and keeps Pro for 7 days if GitHub can't be reached. Anything you made past a Free limit stays saved and comes back when you go Pro.

## Limits worth knowing

- **Disabling an extension per folder.** VS Code gives extensions no way to disable another extension. Geared records the rule in `.vscode/extensions.json`, shows which unwanted extensions are running, and opens their page, where *Disable (Workspace)* is one click.
- **Mouse gestures.** Most mouse actions are fixed in VS Code. The Studio collects every mouse setting that does exist; new mouse gestures are not possible from an extension.
- **Focus follows mouse.** VS Code tells extensions where the pointer is only when it rests on editor text, so focus moves after the hover delay (`editor.hover.delay`), and only between editor groups. It waits while you type.
- **External terminals** open in a separate window; VS Code cannot embed another terminal app inside its panel.

## Privacy

Geared sends nothing anywhere, except one request to GitHub's API (`api.github.com`) when it checks your sponsorship. That request uses your GitHub sign-in in VS Code with the `read:user` scope only. There is no telemetry.

## Settings

All settings start with `geared.`: `layouts`, `macros`, `terminal.layouts`, `terminal.snippets`, `terminal.openOnStartup`, `terminal.external`, `terminal.externalCommand`, `statusButtons`, `extensionSets`, `workspaceConfig.apply`, `coach.enabled`, `coach.quietMinutes`, `focusFollowsMouse.enabled`, `focusFollowsMouse.typingGuardMs`, `statusBar.showPlan`. Settings that can run something (macros, terminals, snippets, buttons) are ignored from untrusted folders, and the external terminal command can only be set in your own user settings.

## Support

Report a problem or ask for a feature at [github.com/dariusoh/geared/issues](https://github.com/dariusoh/geared/issues).
