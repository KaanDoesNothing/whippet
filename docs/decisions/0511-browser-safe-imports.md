# 0511: Browser code may call `whippet-lang/client` and `whippet-lang/format`

**Status:** accepted, 2026-12-30. Refines [0261](0261-client-compiler.md) and [0465](0465-color-mode-in-browser-code.md),
for [0015](0015-quality-of-life-helpers.md).

## Problem

Browser code may not call imported functions (WHIP3010): imports are server code. `toast()`, `confirm()`, `copy()`,
`share()` and the formats must be called in handlers and in browser-computed text, or the helpers are useless in
templates.

## Decision

- `BROWSER_MODULES` (`compiler/live/names.ts`) lists the entry points whose exports work the same in the browser:
  `whippet-lang/client` and `whippet-lang/format`. Value imports from them that are not stores form
  `FileNames.browser`.
- The markup checks treat those names like globals: browser code keeps them as written (no capture, no WHIP3010), and
  pieces that use them alone still run on the server. The typo check for actions skips them.
- The client module imports every binding of those import lines as written, next to the stores; the bundler drops
  what browser code does not call. Importing `confirm` therefore replaces `window.confirm` in that template only.

Every other import keeps WHIP3010. No new syntax: the template imports the helper as any other name.

## Not chosen

- **Built-in names** (`toast` without an import, like `pending`): invisible in the shadow types and in completion,
  and `confirm` would silently replace the browser's.
- **A namespace on the scope** (`$$s.helpers.toast`): needs runtime code on every page.
