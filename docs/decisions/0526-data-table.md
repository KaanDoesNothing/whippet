# 0526: DataTable in the browser or on the server

**Status:** accepted, 2026-12-30. Part of [0520](0520-ui-kit-package-and-imports.md). APG pattern: sortable table
(`aria-sort` on the sorted column header, a button inside each sortable header).

## Decision

- **In the browser (default).** `rows` go into the component's client state once (`data-w-state`), and the table
  renders `pageSize` row slots, like the combobox (0524). Sorting (stable, numbers as numbers, text with
  `localeCompare` and numeric collation, empty cells last), filtering (case-insensitive over every cell) and paging
  change an `order` list of row indexes; each cell reads its row through it. One handler, on a `tablerefresh`
  event the controls send, recomputes the order, so the logic is written once.
- **On the server (`server`).** `rows` is the current page and is rendered on the server; nothing goes into
  client state. Each change sends `tablechange` with `{ sort, direction, page, query }` (0528); a live component
  around it calls an action that loads the page, and passes `sort`, `direction`, `page`, `query` and `total` back
  as props. The client state of the controls survives the morph (0272), so the controls and the rows agree.
- **Selection** (`selectable`): a checkbox per row, labelled with the row's first column, and one for the visible
  page; the keys (`rowKey`, `id` by default) are client state and are sent as `tableselect`.
- Sorting goes back to the first page. The scroll container is a labelled, focusable region, so a keyboard can
  scroll a wide table at 360 px. A status line says the page and the number of rows.

## Limits

Cells are text: `String(value)`. Rows must be records of strings, numbers, booleans or `null`; a TypeScript
interface without an index signature does not fit `Record<string, ...>`, so the docs show an index signature. The client
mode holds every row in the page, so it suits hundreds of rows; use `server` beyond that.
