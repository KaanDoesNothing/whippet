# 0763: `http.server.active_requests` cannot leak

**Status:** accepted, 2026-12-31. Item 4 of [0020](0020-next-wave.md). Closes gap 4 of
[0729](0729-devtools-waterfall-overhead-and-gaps.md).

## Problem

The up-down counter went up in the request hook and down in `onAfterResponse`. When Elysia does not call
`onAfterResponse` (a response from an app's own `onRequest` hook registered after the plugin, as 0708 found for the
overload gate; possibly a client that goes away), the counter stayed one too high forever.

## Decision

Each counted request is registered in a `FinalizationRegistry` with its method; the request's open record (kept in
a `WeakMap` keyed by the `Request`) is the unregister token. `requestFinished` unregisters it and takes it off at
once, as before. A request that is never finished is taken off when the runtime collects its `Request` object, which
happens once Bun and Elysia let go of it after the response. The counter is therefore eventually right without any
timeout guess, and a finished request is never taken off twice.

Totals reset between tests (`resetMetrics`) carry a generation number; a late finalizer or finish from before a reset
does not touch the new totals.

Measured on Bun 1.5.0: a `Request` started and dropped inside a function is collected after `Bun.gc(true)` and the
counter returns to 0 (test `early.test.ts`).

## Not chosen

- An observable gauge counting a `Set` of open requests with a maximum age: it needs a guessed age, and long
  requests (uploads, streamed pages) would be dropped from the count while still open.
- `request.signal`'s `abort`: it reports a client that left, not a response whose end Elysia skipped.

The span of such a request is still not exported: its end time is unknown, and a guessed one would mislead.
