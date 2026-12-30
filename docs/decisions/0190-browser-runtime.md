# 0190: The browser runtime, first version, and its Alpine dependency

**Status:** accepted, 2026-12-30. Implements milestone 5, item 4, against the contract in
[0170](0170-live-protocol-contract.md). Alpine and its morph plugin were replaced by the runtime's own signals and
morph in milestone 9: [0360](0360-signals-runtime.md), [0361](0361-own-dom-morph.md),
[0364](0364-alpine-dependencies-removed.md).

## Dependencies

Two runtime dependencies of `whippet-lang`, pinned exactly because they are bundled into a file every live page
downloads:

- `alpinejs` **3.17.6** (released 2026-12-01)
- `@alpinejs/morph` **3.17.6** (same day)

Neither ships TypeScript types; `src/client/alpine-types.d.ts` declares the four members the runtime uses
instead of adding `@types/alpinejs`. The decisions below were checked against the installed 3.17.6 sources, not
memory: morph only integrates with Alpine components through a global `window.Alpine`, and the ES module build of
Alpine sets no global and scans nothing until `Alpine.start()`.

## Alpine is hidden, and not started

`src/client/alpine.ts` is the only module that imports Alpine. It exports `reactive`, `effect` and `morph`;
everything else is Whippet's own code. The runtime never calls `Alpine.start()` and never sets `window.Alpine`, so:

- no `x-` attribute anywhere on the page is read or evaluated, including in content the app did not write;
- Alpine evaluates no expression, so **no `unsafe-eval` is needed under a Content Security Policy in milestone 5**;
- templates, errors, attributes (`data-w-*`) and the public API never mention Alpine. The minified bundle
  contains Alpine's own strings, which only a reader of the served file sees.

Alpine's reactivity drives the `pending()` attributes; morph patches the DOM.

### The CSP build

`@alpinejs/csp` 3.17.6 was installed and measured: 23.9 kB gzipped against 19.9 kB for the standard build. It only
matters once Alpine evaluates expressions, which milestone 5 never does, so the standard build is used. Milestone 6
(`@client`, `show`, handlers with several statements) is where Alpine would start evaluating, and it must choose
then: the standard build, which needs `'unsafe-eval'` (the brief asks for that limit to be documented), or the CSP
build, whose expression subset may be enough because the compiler controls every expression. Milestone 9 replaces
Alpine either way.

## How the runtime binds the markup

- **Handlers** (`data-w-on`) are not bound per element. Each root gets one listener per event name in use (added
  after each morph if new names appear): bubbling events are handled as they bubble, walking from the target up to
  the root, so `.stop` on an inner element stops the outer ones; events that do not bubble (`focus`, `mouseenter`)
  are caught on the way down and run the target's handlers only. `.window` handlers listen on `window`. The
  attribute is read when the event happens, so elements the morph adds, changes or removes need no rebinding.
- **Modifiers:** `prevent`, `stop`, `once` (per element, kept across morphs), `self`, `window`, `debounce` and
  `throttle` (250 ms without a time, whole `ms` or `s` values only: modifiers are split on dots, decision 0013),
  and key names: `KeyboardEvent.key` in kebab case (`enter`, `arrow-down`), plus `space`, `esc`,
  `up`/`down`/`left`/`right`; `ctrl`, `shift`, `alt`, `meta`/`cmd` must be held and also work on mouse events.
  `prevent` and `stop` apply at once; the action call is what is debounced, with the arguments of the last event.
- **Bindings** (`data-w-bind`): `input` and `change` events record the value per state path. The values changed
  since the last request go with the next action and are then forgotten. Numbers from `type=number|range` fields
  are sent as numbers, a multiple `select` as an array, a radio bound with `value` as the value of the checked one.
- **Pending** (`data-w-pending`): a counter per action (and one for any action) while requests are queued or
  running. Boolean attributes are set bare or removed, `aria-*` and `data-*` get `"true"`/`"false"`, as the
  server writes them. Disabling the focused button would drop focus to the page, so the runtime puts focus back
  when that button is enabled again.
- Several entries in `data-w-bind` and `data-w-pending` are separated by spaces, as the compiler writes them;
  `;` is accepted too. `on*` names in `data-w-pending` are ignored.

## Requests and answers

One promise chain per component: a request starts after the previous one finished, with the snapshot the previous
answer signed. Components do not wait for each other.

| Answer                                     | What the runtime does                                                                                                                                                                                                                                                                   |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `200 {html, snapshot, events}`             | Morphs, then fires each event as a bubbling `CustomEvent` on the root (it reaches `window`). Hides a failure message.                                                                                                                                                                   |
| `200 {redirect}`                           | `location.assign`, only for URLs that pass the server's allow-list (`isSafeUrl` from `server/url.ts`, shared rather than copied) and resolve to `http:`/`https:`; queued requests are not sent.                                                                                         |
| `409`, `403`                               | `location.reload()`; queued requests are not sent. 409 is another build, an expired snapshot or an unknown component (0181); 403 is a snapshot of another session (signed out or in as someone else), so a fresh page gets a new one, or its guard sends the visitor to the login page. |
| other status                               | Shows the server's `error` text, or a generic message. Typed values stay in the fields.                                                                                                                                                                                                 |
| no answer, timeout (30 s), unreadable body | Shows "Could not reach the server…" with **Try again** and **Dismiss**. The bindings that were not delivered go with the next request unless the visitor changed them meanwhile.                                                                                                        |

The message is one `role="alert"` element at the bottom of the viewport, styled through the CSSOM (so a
`style-src` policy without `'unsafe-inline'` allows it) and restylable through `[data-whippet-notice]`. Escape or
**Dismiss** closes it and returns focus to where it was when it appeared. Focus does not move to it on its own.

## Morphing

The new HTML is morphed into the root (attributes included, so the root takes the new snapshot). Elements are
matched by `data-w-key` (the `@for` key, decision 0171) or `id`. Around each morph the runtime saves and restores:

- **focus and selection:** an element the morph moved is focused again; one it replaced is found again by id,
  `name` or position. The selection is restored when the text is unchanged;
- **values typed since the request was sent:** an event counter is read when the request is sent. A bound field
  edited after that keeps the visitor's text; one that was not takes the server's new value (an action that
  clears `draft` clears the field). Unbound fields keep what the visitor typed;
- **scroll positions** of the window and of scrolled elements in the component.

## Not done in this version

- No `show`, `@client` state or handlers with more than one action call (milestone 6, WHIP9001 until then).
- No retry with backoff, no offline queue: a failed action is dropped after the message, and **Try again** sends
  it once more.
- A live component on a page without `@whippetHead` gets no runtime (0192).
