# 0272: How the runtime runs client components, stores and modal dialogs

**Status:** accepted, 2026-12-30. Implements the runtime half of [0260](0260-client-state-contract.md), with the
names of [0270](0270-client-runtime-scope-and-markup.md).

Modal dialogs: amended by [0323](0323-modal-tab-wraps.md) (Tab wraps around).

## Roots and ownership

Every `[data-w-client]` and `[data-whippet]` element is a root. An element belongs to the nearest root around it,
itself included, and only its own root's listeners and effects touch it. Handler listeners stay on each root (0190),
now one bubbling and one capturing listener, since a client root can be the target of its own event. `.stop` on an
inner component's element stops the outer roots, whose listeners come later.

## Effects

Each client root's state is `reactive(module.state?.(init) ?? init)` from `data-w-state`, read once. One effect per
root applies all its bindings (`show`, text, attributes, classes, styles, client `bind`) and re-runs when anything
it read changes: its state, a store, or the `pending` counters of the live component around it. After a morph the
live runtime calls `connectAll(root)`: new client roots connect, the effects of the roots inside run again at once
(the morph wrote the server's attributes and text back), and roots that left the page are released.

The server renders the **initial** client state on every action, so after a morph the client values win again in
the same task, before the browser paints. Client state therefore survives every morph of a live component around
it as long as the morph keeps the root element (it matches by position, `data-w-key` or `id`).

A `data-w-bind` path whose first name is client state or a store is written to it on `input`/`change` and never sent
with an action; any other path is server state as before.

## Stores

`whippet-lang/client` exports `store(name, initial, { persist })`. It returns a deep-frozen JSON copy of `initial`
(the server renders with it and shares the module between requests) carrying `{ name, json, persist }` under
`Symbol.for("whippet.store")`. The runtime makes one reactive instance per name per page from the JSON, restores a
saved value from `sessionStorage`/`localStorage` (`whippet:store:<name>`, merged over the initial fields), and saves
after every change. Storage that throws (privacy settings, sandboxed frames, full) leaves the store working for the
page only. Tabs are not kept in sync.

## Modal dialogs

`dialog[data-w-modal]`: a `MutationObserver` opens each one with `showModal()` the first time it is in the page
(unless `data-w-show` controls it, in which case `show` opens and closes it), and records the focused element. When
it closes (Escape, `form method="dialog"`, `show` turning false) or is removed, focus goes back to that element if
focus is lost (on the body or still in the dialog). Morph keeps an open dialog's `open` attribute, which the
server's HTML never has. A dialog the visitor closed stays closed until it is shown again; with `show`, authors add
`on:close={open = false}` (the guide says so) so the state follows Escape.

## Errors

A compiled function that throws logs `[whippet] browser code failed:` and the binding writes nothing; the rest of
the page keeps working. `call()` from an island with no live component around it logs an error.
