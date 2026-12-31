# 0826: Request cancellation: tests, measurements and gaps

**Status:** accepted, 2026-12-31. Closes item 1 of [0023](0023-loop-wave-five.md) with
[0825](0825-request-cancellation.md).

## Tests

- `packages/whippet/test/cancel/plugin.test.ts`, against a real `Bun.serve` (the plugin on Elysia's `listen`) and a
  client that aborts its `fetch` with an `AbortController`:
  - a `@route` load waiting on `ctx.signal` stops 100 ms in with `AbortError: The client disconnected.`, never
    finishes, logs nothing, and its `load` span has `whippet.cancelled: true` and no error status;
  - a deferred load of a streamed page stops once the client read the shell and left;
  - a server route's `ctx.signal` aborts, and nothing is logged;
  - a same-origin `fetch` line's in-process request sees its own `ctx.signal` abort;
  - a streamed page that completes aborts a deferred load no `@await` shows, with `The page is complete.`, while a
    load that finished is untouched;
  - a client that reads to the end gets the whole page and no signal aborts;
  - **Postgres:** a deferred `SELECT pg_sleep(5)` through `db.withSignal(ctx.signal)` rejects with the signal's
    reason when the client leaves, and `pg_stat_activity` shows no `pg_sleep` running afterwards: the server
    stopped the statement. It runs when `WHIPPET_TEST_POSTGRES_URL` is set and is skipped with a note otherwise;
    it passed against `postgres:15-alpine` in Docker.
- `packages/whippet/test/cancel/units.test.ts`: the signal made on first read and hidden from spreading; a signal
  read after the disconnect is aborted already; `isCancelled` without reading it; a `TimeoutError` passed through;
  one reason only; an own `signal` field wins; `testContext()`; `isCancellation` with `cause` chains and its depth
  limit; `within`; the `499` answer; `streamBody` reporting `stopped` and `complete`; a `fetch` line stopped by the
  signal (and a non-error reason); `db.withSignal` on SQLite (refused after the abort, a wait on another's
  transaction stopped, a transaction rolled back, `primary`); spans; the request span; through `app.handle`, a
  reader that cancels the body (`The client stopped reading the page.`), with and without `@catch`; an
  `AbortError` of the app's own with the client present is still a logged `500`; with the client gone, `499` and
  no log.
- `src/server/cancel.ts` has full line coverage.
- Unchanged and passing: `test/streaming`, `test/fetch`, `test/telemetry`, `test/live`, `test/data` (Postgres
  included), `test/server`, `test/router`, `test/integration`; e2e `examples/site/test/streaming.e2e.ts` and
  `examples/navigation/test/navigation.e2e.ts`; `bun run docs:build`.

## Measurements

`bun bench/run.ts --check` passes. On the development machine (Ryzen 7 5800, Windows, Bun 1.5.0):
`http GET /blog (identity)` 7,378 requests/s (-1.8% time against the baseline), `(br)` 5,284 (-12.4%),
`(traced, exported)` 6,923, `(traced, not sampled)` 7,498: within the run-to-run noise. The per-request cost is one
object, one `WeakMap` entry and one property definition; the controller exists only for requests that read
`ctx.signal`.

## Gaps

- **SQLite cannot interrupt a statement.** `bun:sqlite` has no `interrupt`; the signal is checked before each
  statement. A long statement that started runs to its end (and blocks the thread meanwhile, as before).
- **The request span of a streamed page** gets `whippet.cancelled` only when the client left before Elysia reported
  the response, which for a stream is when the shell went out. A visitor who leaves during the late content shows
  on the spans of the loads that stopped, not on the request span.
- **Elysia and `DOMException`.** Elysia reads `error.code` as its error code, and a `DOMException` has a numeric
  legacy `code` (20 for `AbortError`, 23 for `TimeoutError`). Such an error thrown by an app while its client is
  still there (`AbortSignal.timeout()` in a load, say) is therefore not seen as a server fault: Elysia answers its
  default 500 and nothing is logged. This predates 0825 and is left as found; the test of an app's own abort
  uses an `Error` named `AbortError`. Closed by [0840](0840-thrown-error-codes.md).
- **Telemetry decides by name.** A span's `recordError` cannot see the request, so any `AbortError` marks it
  cancelled, including a job stopped because its worker was told to stop.
- **Socket routes.** `ctx.signal` of a WebSocket route is the upgrade request's; whether Bun aborts it when the
  socket closes is not tested. Use the route's `close` handler.
- **No browser test** of cancellation itself: the server tests use a real server and `fetch`, which is what a
  browser's closed tab looks like to the server; the navigation e2e already covers the browser letting go.
