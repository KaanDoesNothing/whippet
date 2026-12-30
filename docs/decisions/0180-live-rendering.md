# 0180: How the server renders a live component

**Status:** accepted, 2026-12-30. Refines [0170](0170-live-protocol-contract.md) on the server side. One point
(guard before init) differs from the order in the milestone 5 task and is raised for review.

## Registration

`component({ ..., live })` from `whippet-lang/runtime` registers `{ id, name, live }` in a process-wide map
(`src/live/registry.ts`) when the compiled module is evaluated, which is the brief's "importing a live component
registers it under a stable id". A later registration under the same id replaces the earlier one, so `bun --hot`
serves the new code. The returned component's `render` runs through the live server; the definition's own
`render` is **not called** for a live component (the compiler may emit a stub).

A snapshot naming an id that is not registered (a page not yet imported since a restart, or a component removed
by a deploy) gets `409 {"reload": true}`: reloading renders it again. A `whippet build` bundle imports every
`.whip` file at startup (0122), so this only happens in development or in drop-in apps that import pages lazily.

## First render

The plugin attaches its live configuration (keys, identity, build id, expiry, limits) to every request's
resolved context under `Symbol.for("whippet.live")`, non-enumerable (`src/live/config.ts`). A live component
rendered anywhere in the request (route `render`, file routes, layouts, 404 pages) finds it through
`$ctx.context`. Outside the plugin there are no keys, and rendering a live component throws a clear error.

Order: **guard → init → load → render**, then the snapshot is signed. The task description listed init before
guard; guard first is chosen because init may read data (`state name = ctx.user!.name`) and must not run for a
visitor the guard turns away. The brief only says the guard "runs before the first render", which both orders
satisfy. The guard sees empty state on the first render; on actions it sees the snapshot's state.

## Root element

`<div data-whippet="…" data-whippet-component="<id>" style="display:contents">…</div>`. The inline style keeps
the element out of the layout without a stylesheet. A strict Content Security Policy needs
`style-src-attr 'unsafe-inline'` (or the hash) for it; the Alpine runtime already needs `unsafe-eval`, so this is
recorded rather than worked around. A later milestone can move it into the runtime's CSS.

## Props and state are JSON, checked

Props and state must survive JSON unchanged, so the first render (which has the original values) and every
action render (which decodes them) agree. `assertJson` refuses `Date`, `Map`, class instances, `NaN`,
`undefined` in arrays, functions, bigints and cycles with the path of the value; `undefined` object properties
are dropped as JSON does. The first render works on a JSON copy of the props. Schema-backed state is checked
against its schema after init and after every action; a mismatch is a bug in the component and throws (500 on an
action) instead of signing bad state.

## Nesting, children and slots

A live component rendered while another live component renders throws (detected with `AsyncLocalStorage`), at
first render and on actions. The compile-time check is the compiler's (0170 scope item 1); this is the backstop.
Live components receive no `@children` or slots: an action re-renders without its caller, so they could not be
repeated. `LiveEnv` has no field for them.
