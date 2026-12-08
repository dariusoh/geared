# Make your own shortcuts and macros

A **macro** is a list of steps that run in order:

- a VS Code command, with or without arguments
- text run in a terminal
- text typed into the editor
- a pause
- another macro

**Geared: New Macro** walks you through it, and **Geared: Add Shortcut** (`Ctrl+Alt+G K`) gives a macro or any command a key.

Before it writes anything, Geared checks the key against every binding VS Code and your extensions already use, including the first half of two-step chords. If the key is taken, you decide: make yours win, or remove the other binding. Your keybindings.json keeps its comments and layout.

The **Shortcut Coach** watches for things you do with the mouse that a key would do faster, such as selecting whole lines or jumping far through a file, and suggests the key. Turn it off with **Geared: Shortcut Coach: Turn On or Off**.

Coming from another editor? **Geared: Install a Keymap** sets up Vim, Emacs, JetBrains, Sublime Text, Visual Studio, Atom, Eclipse or Notepad++ keys.
