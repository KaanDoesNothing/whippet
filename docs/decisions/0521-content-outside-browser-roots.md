# 0521: Content passed to a kit component stays outside its browser root

**Status:** accepted, 2026-12-30. Part of [0520](0520-ui-kit-package-and-imports.md). Raises one runtime gap.

## The problem

An element belongs to the nearest `[data-w-client]` or `[data-whippet]` around it (0270). Default content and slots
are rendered by the component that receives them, inside its markup. So when a component with `@client` wraps
`@children`, the caller's handlers in that content (`data-w-on` with the caller's function indexes) are looked up
in the wrapper's client module: they run the wrong function or none. The same holds for the `data-w-client` the
compiler adds for `dialog(modal)`.

## Decision

The kit never puts a browser root around content it receives:

- **Tabs** has no browser code. Its tab row is a part (`parts/TabList.whip`) with the selected index as client
  state; the panels are `TabPanel` calls next to it. Which panel shows follows the row's `aria-selected` through a
  stylesheet rule per position (the n-th panel shows when the n-th tab is selected, using `:has()`), written for
  twelve positions; more than twelve tabs is a documented limit. The server renders
  `aria-selected`, so the right panel shows before any script and after every morph.
- **Accordion** and **AccordionItem** have no browser code. The heading and button are a part
  (`parts/AccordionTrigger.whip`) with `expanded` as client state; the region follows `aria-expanded` the same way.
  With `single`, opening an item sends a `uiaccordion` event on `window`, and the other items of the same
  accordion close themselves.
- **Dialog, Drawer, Popover** use the browser's own invoker commands and popover attribute (0522), so they need no
  client module at all; `open` writes `data-w-modal` directly, which the runtime already opens with `showModal()`.
- **Tooltip** wraps its children in its root, so its children are the button's label only (text and icons); the
  docs say so.
- Components whose content comes from props (DropdownMenu, Combobox, DataTable, CommandPalette) are ordinary
  client components.

## Handlers and `$event.currentTarget`

Listeners sit on each root (0272), so in a handler `$event.currentTarget` is the root, not the element the handler
is written on. The kit uses `$event.target` (with `closest()`) or the element's id instead. The client-state guide
should say this; it is listed in 0529.

## Gap to raise

Slot content keeping its author's scope (the caller's root, not the receiver's) would let wrappers hold state of
their own. It needs the compiler to mark slot content with its owner, or the runtime to resolve functions by the
module id written next to each `data-w-on`. Not done here: the kit does not need it, and it touches every client
component.

**Update (2026-12-31):** the gap is closed by [0672](0672-content-keeps-its-owner.md): content keeps its author's root.
The kit's components keep their structure, which still needs no client module where none is needed.
