# 0593: Client blocks in lists, tables and selects sit between comments

**Status:** accepted, 2026-12-30. Changes the holder rule of [0501](0501-client-rendered-blocks.md) for some parents.

## Problem

A client-rendered block that is not the only child of its element got a `div data-w-wrap` around it (0501). A `div`
is not allowed in `ul`, `ol`, `tbody`, `tr` or `select`; the HTML parser even moves it out of a table, so the
browser's DOM no longer matched what the runtime expected.

## Options

1. An element valid in the context. There is none for `ul` and `ol` (a wrapping `li` changes the list, and an `li`
   inside an `li` is closed by the parser), nor inside `tbody` or `select` (no `tbody` in a `tbody`, no `optgroup`
   in an `optgroup`).
2. Make the whole parent the block, siblings included. The siblings would then render in the browser, so a
   component or `@html` next to the block would become an error (WHIP3026) for content that never changes.
3. Mark the block with two comments and morph only between them.

## Decision

Option 3, and only where a `div` is not allowed: when the parent is `ul`, `ol`, `menu`, `dl`, `table`, `thead`,
`tbody`, `tfoot`, `tr`, `colgroup`, `select`, `optgroup` or `datalist`. Everywhere else the `div` stays (it works and
is tested), which keeps the change small.

- **Markup.** The server writes `<!--w:N-->`, the block, `<!--/w:N-->`, where `N` is the render function's index.
  The parent gets `data-w-ranges="N M"` (one entry per block it holds) and the blocks' captures in its `data-w-cap`,
  so handlers inside a block find them on an ancestor, as before. Comments do not count for `:first-child` or
  `:nth-child`, so zebra-striped rows stay right.
- **`@let`.** A parent that also holds an `@let` keeps the `div`: its captures are written in the parent's
  attributes, before the `@let` exists.
- **Runtime.** `renderBlocks` finds each range's comments, renders the block, parses the HTML in a copy of the parent
  (so rows parse as rows and options as options) and calls `morphRange(parent, start, end, next)`.
- **Morph.** `patchChildren` takes an optional start and end node; with them it only reads, moves, inserts and
  removes the children between, and keyed matching stays within the range. Without them it is unchanged.
- The comments are written with code generation's `@html` node, not as text, which would join neighbouring text with
  a space.

## Tests

- `packages/whippet/test/fetch/compile.test.ts`: a list with items around a block, two blocks in one `tbody` and one
  in a `select`, and the `@let` fallback.
- `packages/whippet/test/client/morph.e2e.ts` (Chromium): a keyed block among list items reorders, changes and adds
  items without touching the items around it; rows of a table body are emptied and filled again.

Not yet covered: a browser test of a compiled component with such a block (compile and runtime together).
