# 0527: Command palette on the keyboard shortcuts helper

**Status:** accepted, 2026-12-30. Part of [0520](0520-ui-kit-package-and-imports.md). Builds on the shortcuts
helper of [0516](0516-keyboard-shortcuts.md).

## Decision

- The palette's root has `on:keydown.window.mod.k.prevent` and `data-shortcut={label}`, the template form of a
  listed shortcut (0516): Ctrl+K (Cmd+K on Apple platforms) toggles it, and the `?` help lists it with the right
  keys for the platform. Nothing of the helper's own code is imported; the kit only uses its markup contract.
- The dialog is `dialog(modal show={open})` (0272), so focus moves in, the page is inert and focus returns. The
  shortcut reads the dialog's own `open`, not the state, because Escape closes the dialog before its `close`
  event updates the state.
- Inside, the input is a combobox over a listbox (as in 0524): typing filters `items` by label, group and
  keywords; ArrowDown and ArrowUp move (wrapping), Ctrl+Home and Ctrl+End jump, Enter runs the active item or the
  first match. An item with `href` navigates; any other sends `paletteselect` with its id (0528).
- `paletteopen` on `window` opens it from other code; `button: false` hides the built-in button.
