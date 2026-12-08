# Share it with one file

`.vscode/geared.json` (Pro) holds a folder's setup in four parts:

- `gui`: a preset, an accent color and look settings
- `shortcuts`: macros, and keys that work only in this folder
- `terminal`: terminal layouts, snippets, and a layout to open at start
- `extensions`: what the folder needs and what it doesn't want

Commit it, and everyone who opens the folder with Geared gets the same setup. VS Code checks the file as you type it.

It is safe to open from someone else's repository. Geared reads it only in folders you trust, shows you every change and every command it can run first, and asks again whenever the file changes. A config file can only change how VS Code looks: settings that point at programs, paths, shells or environments are refused, and so are settings that turn off the trash or delete confirmations. A terminal in the file can set only a `command`, never its shell program or environment.

To move your own setup to another machine, use **Geared: Export My Setup** and **Geared: Import a Setup**.
