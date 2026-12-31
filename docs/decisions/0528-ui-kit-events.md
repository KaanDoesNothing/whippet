# 0528: How kit components tell the page what happened

**Status:** accepted, 2026-12-30. Part of [0520](0520-ui-kit-package-and-imports.md).

## Decision

Kit components do not take callbacks (props are server values, and functions cannot reach the browser). They send
bubbling `CustomEvent`s from their own elements, and the page handles them with the existing `on:` family on an
element around the component (handlers on a component call are WHIP2004):

| Event            | From           | `detail`                                  |
| ---------------- | -------------- | ----------------------------------------- |
| `menuselect`     | DropdownMenu   | the item's `value` (its label by default) |
| `comboboxchange` | Combobox       | the chosen option's `value`               |
| `tablechange`    | DataTable      | `{ sort, direction, page, query }`        |
| `tableselect`    | DataTable      | the selected row keys, as strings         |
| `paletteselect`  | CommandPalette | the item's `id`                           |

```pug
div(on:menuselect={remove($event.detail)})
  DropdownMenu(id="row-actions" label="Actions" items={actions})
```

Two events go the other way, on `window`: `paletteopen` opens the command palette, and `uiaccordion` (internal)
closes the other items of a single accordion. Names are one lower-case word, like the DOM's own (`toggle`,
`close`), so they read as ordinary events and need no new syntax. `$event.detail` is typed `any` by the shadow
(0262), so an action validates it with its `t` schema like any other input.
