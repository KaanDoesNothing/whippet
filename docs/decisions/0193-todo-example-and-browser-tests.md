# 0193: The todo example, browser tests and the runtime size benchmark

**Status:** accepted, 2026-12-30. Implements milestone 5, item 5, and the brief's "browser runtime size" benchmark.

## `examples/todo`

A fresh project like `examples/site`: `whippet.config.ts` (secret, cookie sessions), `app/pages/_layout.whip`
(document, `@whippetHead`), `app/pages/index.whip` and the live `app/components/Todos.whip`: `state draft` with a
`t.String({ maxLength: 200 })` schema bound to the field, `load todos`, and the actions `add` (fails with
`"Enter a task."` when empty, dispatches `todo-added`), `toggle(id: t.Integer())` and `remove(id: t.Integer())`.

Storage is an in-memory `bun:sqlite` database. Every row and every query carries the visitor, which is the
session's public id: the layout's `@route` starts an empty session on the first visit, so each browser has its own
list and live snapshots are signed for that session (the default identity, 0103). An id from another visitor's
list matches no row.

## Browser tests

Two `bun test` files run Chromium through `playwright` (0045), named `*.e2e.ts` so `bun test` without paths (the
unit run and coverage) never starts a browser:

- `examples/todo/test/runtime.e2e.ts`: the runtime against hand-written markup that follows 0170 exactly, with a
  scripted endpoint, so a failure points at the runtime: bindings, focus and caret, fast typing, scroll, queue
  order and one request in flight, pending attributes, network failure and retry, keyboard dismissal, error
  answers, 409, redirects (and refusing `javascript:`), dispatched events and `.window` handlers, each modifier.
- `examples/todo/test/todo.e2e.ts`: the real example (compiler, server and runtime): add/toggle/remove from the
  keyboard only, validation, one list per visitor, focus while results update, fast typing during a slow request,
  overlapping actions applied in order with each request carrying the previous answer's snapshot, network
  failure, a new build under an open page (409, then reload), `dispatch()`, axe (WCAG 2.2 AA) empty, with tasks,
  with an error and with the failure message.

`bun run e2e` runs both; `bun run check` runs it last. Slow servers are simulated with Playwright routes, and the
"new build" test swaps the app behind the test server's port.

## Runtime size

`bench/run.ts` measures the gzipped bundle (`browser runtime (gzip)`, unit `bytes`). Sizes do not depend on the
machine, so `bench:check` fails at 10% growth instead of the 25% allowed for timings. Measured on 2026-12-30:
**77.0 kB minified, 26.6 kB gzipped**, of which Alpine is about 20 kB and morph 2 kB.
