# 0260: Client state is compiled ahead of time

**Status:** accepted, 2026-12-30. Written by the lead so the milestone 6 compiler and runtime agents can work in
parallel. Refinements go in 0261–0269 (compiler) and 0270–0279 (runtime), agreed through the lead.

## Decision

Browser code (handlers, `show`, attributes and text that mention client state or `pending`) is **compiled to
real JavaScript functions at build time**, never evaluated from strings. This keeps milestone 5's property that
the page needs no `unsafe-eval`, and it is most of milestone 9's work done early: milestone 9 then only has to
replace Alpine's reactivity and morph with a small signals runtime.

## Contract

- **Client module.** The compiler emits, next to the server module, a browser module per component (a second
  output of `compile`, e.g. `result.client`): `export default { state: (init) => ({...}), fns: [ ... ] }`. Each
  entry of `fns` is a plain function `(scope) => value` or `(scope, $event) => void`, where `scope` exposes the
  component's client state, shared stores (decision 0009), captured server values, `pending(name?)`, and
  `call(action, args)` for server actions. The Bun plugin bundles the client modules of a page's components into
  one content-hashed script, linked from `@whippetHead` like the runtime (0192); pages without browser code get
  no script.
- **Markup.** A component with `@client` (or browser code) gets a root `data-w-client="<module id>"` with
  `data-w-state="<JSON initial client state>"` and `data-w-cap="<JSON captured values>"`. Elements carry:
  `data-w-on` entries with `fn` indexes instead of a single action, `data-w-show="<fn>"` (the server renders the
  initial `hidden` state, so nothing flashes), `data-w-text="<fn>"`, `data-w-attr="name:<fn> ..."`,
  `data-w-class="name:<fn> ..."`, `data-w-bind` for client state.
- **Captures.** A server value used in browser code is captured during rendering as a JSON constant of the exact
  path used (`user.id`, never `user`), keyed per element, and read through `scope`. Tests must prove no whole
  object is ever captured.
- **Islands.** A component with only `@client` may contain live components (the brief); names never leak between
  nested components: each root has its own scope.
- **Modals.** `dialog(modal)` opens with `showModal()` when inserted and returns focus to its opener when removed.
- **CSP.** The live root's `display: contents` moves from an inline style to a stylesheet rule on
  `[data-whippet]`, so a strict `style-src` works.
