# 0524: Combobox with a fixed number of option slots

**Status:** accepted, 2026-12-30. Part of [0520](0520-ui-kit-package-and-imports.md). APG pattern: combobox with
listbox popup and list autocomplete, focus staying in the input (`aria-activedescendant`).

## Decision

- The list is rendered on the server as `limit` option slots (50 by default). Each slot shows the label of
  `results[slot]` and is hidden when there is none, so the browser fills the list by changing client state only:
  no markup is built in the browser and nothing is evaluated. Client-rendered `@for` (0501) was being built at the
  same time; slots work without it and survive morphs the same way.
- `options` filters in the browser (case-insensitive substring). `source` fetches `?q=<text>` from a same-origin
  URL after 200 ms without typing; a sequence number drops late answers, and the answer must be an array of
  `{ value, label }` (anything else is ignored).
- Keys: ArrowDown and ArrowUp open the list and move the active option (wrapping), Alt+ArrowDown opens without
  moving, Enter chooses the active option, Escape closes the list and, when it is already closed, clears the
  field. Clicking an option chooses it without moving focus.
- The chosen value is submitted as `name` through a hidden input and sent as `comboboxchange` (0528). A status
  region says how many results there are.
