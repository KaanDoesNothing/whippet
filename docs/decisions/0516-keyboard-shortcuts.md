# 0516: Keyboard shortcuts: `mod`, `data-shortcut` and the help dialog

**Status:** accepted, 2026-12-30. Implements item 5 of [0015](0015-quality-of-life-helpers.md).

## Combinations in `on:`

Key modifiers already combined (every one must match, 0170). New: **`mod`**, Cmd on Apple platforms (user agent
matches `Mac|iPhone|iPad|iPod`) and Ctrl elsewhere, and the key name **`question`** for `?`. The parser already
accepted any `[\w-]+` modifier, so the formatter, ESLint and the shadow need no change; the TextMate grammar gives the
system keys (`mod`, `ctrl`, `shift`, `alt`, `meta`, `cmd`, `super`) their own scope, `storage.modifier.key`.

## Listing shortcuts: `data-shortcut`

Templates cannot run registration code, so the markup lists its shortcuts: **`data-shortcut="Label"`** on an element
makes its `keydown.window` handlers shortcuts with that label. A plain-word author attribute, as the conventions ask
(`data-persist`, `data-prefetch`). Two effects:

- **Typing.** The runtime (`handlers.ts`) skips such a handler while the event target is a text field, a select or
  editable content, unless its keys include `mod`, `ctrl`, `alt` or `meta` (`waitsWhileTyping`). Handlers without
  `data-shortcut` keep their behaviour.
- **Help.** `@whippetHead` links the shortcuts script on pages whose HTML holds ` data-shortcut="` (0517). It sets
  `aria-keyshortcuts` (`Control+K`, `Meta+K` on Apple) on those elements, and on `?` (not while typing, and not when
  the markup claims `question` itself) opens a modal `<dialog data-w-shortcuts>` with a `<dl>` of keys (`<kbd>`) and
  labels, plus `?` itself. Escape or the button closes it; focus goes back.

## `shortcut()` for scripts

`shortcut(keys, label, run, { whileTyping })` from `whippet-lang/client` registers a shortcut in a page-wide registry
(`globalThis` symbol) with one `keydown` listener. `keys` uses the `on:` names joined with dots (`"mod.k"`). Matching
is exact for Ctrl, Alt and Meta (`k` does not fire on Ctrl+K); Shift is checked only when named, since `?` needs it.
It returns a remover and does nothing on the server.

## Not chosen

- **Registering every `.window` key handler** as a shortcut: Escape handlers of dialogs would fill the list.
- **A `shortcut` attribute family** (`shortcut:mod.k={…}`): new syntax for what `on:` already does.
