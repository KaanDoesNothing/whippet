# 0825: Request cancellation: `ctx.signal`

**Status:** accepted, 2026-12-31. Item 1 of [0023](0023-loop-wave-five.md). Closes the "deferred loads are not
cancelled" gap of [0809](0809-streaming-polish-tests-and-gaps.md) and changes the last rejected option of
[0802](0802-prefetched-streams-are-let-go.md). Extends [0625](0625-context-reference.md) (a seventh field
on `ctx`), [0816](0816-fetch-line-limits.md), [0552](0552-sqlite-and-postgres-drivers.md) and
[0728](0728-framework-spans.md). No new syntax, no new dependency.

## The problem

When a visitor leaves before a page is done, the server keeps working for nobody: deferred loads run to their end
and their result is dropped (0802), `fetch` lines wait up to `fetch.timeout`, and a slow query holds a database
connection. Bun knows: it aborts `request.signal` when the connection closes (measured on 1.5.0: on a disconnect
only, never when a response completes normally, with reason `AbortError: The connection was closed.`). Nothing in
Whippet passed that on.

## Decision

### `ctx.signal`

- A new field of `ResolvedContext`, `signal: AbortSignal`, named like `fetch`'s option and like `JobContext.signal`
  (conventions: per-request values come from `ctx`, one word per meaning). It exists wherever `ctx` does: `@route`
  loads, `@server` blocks and live actions, server routes, middleware, blueprints and socket upgrades. Hidden from
  spreading like the other six; a `signal` field of the app's own `context` wins, as `log` does.
- It aborts, once, with a `DOMException` named `AbortError` (what `fetch` and `throwIfAborted` throw) whose message
  says why:
  - `The client disconnected.`: the request's own signal aborted.
  - `The client stopped reading the page.`: a streamed page's body was cancelled while the connection stayed (an
    in-process reader, a test).
  - `The page is complete.`: a streamed page's tail was written while some deferred load was still running, which
    means no `@await` shows it; nobody will ever read its result.
- An in-process request (a page's same-origin `fetch` line) whose signal aborted because of the line's time limit
  keeps that `TimeoutError` as its reason.
- **It does not abort when a whole response completes.** Elysia's `onAfterResponse` runs when the handler returned
  its `Response`, before a streamed body ends, so it cannot say "complete" for streams; and middleware may still run
  after `next()`. Only the stream knows when it is done, so only streamed pages abort on completion.
- **Made on first read.** `attachSignal` stores the request and defines a getter; the `AbortController`, the listener
  on `request.signal` (which Bun itself makes on first read) and the reason exist only for requests that read the
  signal or are cancelled. A request that never reads it pays one small object and one `WeakMap` entry.

### Plumbing

- **Streamed pages.** `streamBody` reports `stopped` from `cancel()` and `complete` after the tail; the page renderer
  turns that into `cancelRequest(ctx, why)`. A disconnect that cancels the body says `disconnected`.
- **Deferred loads** get nothing new: `ctx` is already in scope, so `defer(slowThing(ctx.signal))` stops when the
  signal aborts. Stopping stays cooperative: a promise cannot be stopped from outside, and 0802's concern (work that
  writes, stopped halfway) is why it is opt-in per call rather than automatic.
- **`fetch` lines** combine `ctx.signal` with their `fetch.timeout` (`AbortSignal.any`). The combined signal goes to
  `fetch` for other origins, to the in-process `Request` (so the app's own route sees its `ctx.signal` abort), and
  to each body read. A line stopped by the visitor ends with `error: { status: 0, message: <the reason> }`, which
  nobody reads. The page scope takes the signal as a function, so a page without `fetch` lines never makes it.
- **Data layer: explicit, not automatic.** `db.withSignal(signal)` returns the same data object with every statement
  tied to the signal: tables, queries, raw SQL, relations and transactions (`Driver.all` takes an optional third
  argument). Rejected: using the request's signal automatically inside a request scope. The data scope is entered
  only when replicas or the N+1 check need it (0751), so it would cost every request a scope; and a write cancelled
  between two statements of a flow outside a transaction is the half-done work 0802 warned about. With
  `withSignal`, the author chooses, as with `fetch`.
  - **Postgres:** `Bun.SQL`'s `query.cancel()` (Bun 1.5 docs, `runtime/sql.mdx`): a query not sent yet never runs;
    one the server runs gets a cancel request on a second connection. Either way the driver rejects with the
    signal's reason, not Bun's `ERR_POSTGRES_*` error, so callers see one kind of error. A read on a replica that
    was cancelled is not retried on the primary.
  - **SQLite:** `bun:sqlite` runs a statement synchronously inside the call and has no interrupt (checked in
    `bun-types` 1.5.0: no `interrupt` on `Database`), so the signal is checked before each statement, and a query
    waiting for another's transaction stops waiting. A statement that started runs to its end; documented.
- **Jobs, tasks and listeners** are not tied to a request: a job queued by a page runs to its end when the visitor
  left. A job's `ctx.signal` stays its own (timeout or worker stop).

### Errors from aborts

- `isCancellation(error)`: an `AbortError`, or an error whose `cause` chain (up to five links) holds one. A
  `TimeoutError` is a failure, not a cancellation.
- `isCancelled(ctx)`: the request was cancelled, read without making the signal.
- Both together mean "the client is gone, this is why the work stopped": the plugin's `onError` answers an empty
  `499` with `Cache-Control: no-store` (the status proxies log for a request the client closed; no browser sees it)
  and logs nothing; the live action endpoint does the same; a deferred block's failure is not logged as
  `deferred content failed`. An `AbortError` of the app's own while the client is still there stays a server error,
  logged and answered as before.
- **Telemetry:** a span whose work throws an abort gets `whippet.cancelled: true`, keeps an unset status and gets no
  `exception` event (in `recordError`, so every span helper agrees). The request span gets the attribute when the
  request's signal aborted before the response was reported. OpenTelemetry has no cancelled status; an attribute in
  Whippet's namespace keeps the three standard statuses meaning what they mean.

## Rejected

- **A `RequestCancelled` error class as the reason:** `fetch` rejects with the signal's reason, and code that checks
  `error.name === "AbortError"` (most libraries) already handles a `DOMException`. A class would be one more public
  name for the same thing.
- **Aborting on every response's end:** see above; and a signal that aborts right after a successful answer would
  surprise code that captured it for work meant to outlive the response.
- **Passing `ctx.signal` to every outgoing `fetch` automatically** (in the telemetry wrapper): app code that starts
  work meant to outlive the request would be stopped without asking.
