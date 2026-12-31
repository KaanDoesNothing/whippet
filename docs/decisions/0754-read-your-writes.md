# 0754: Read-your-writes within a request, and the request's data scope

**Status:** accepted, 2026-12-31. Part of [0750](0750-data-performance.md).

## The rule

**After a request writes through a replicated data object, every later read of that request goes to the primary.**
A write is any statement that is not a read (0753), `exec`, or the start of `db.transaction`. Reads before the first
write may go to replicas. The next request starts on the replicas again.

So a live action that updates a row and re-renders shows the new row, and a server route that inserts and then
returns the list includes the insert, however far the replica trails.

## Outside the rule

- **The next request.** A form that posts, redirects and then reads can see the replica before it caught up.
  Replication lag is usually milliseconds; for a page that must show the write, read with `db.primary` (or keep the
  write and the read in one action). A sticky cookie was considered: it would make every response with a write
  uncacheable (the page cache stores no response with `Set-Cookie`) and does not help across devices.
- **Outside requests** (jobs, scheduled tasks, scripts): there is no request scope, so reads go to replicas even
  after a write. Use `db.primary` or `db.transaction` there when a read must see the write.

## The scope

A per-request `AsyncLocalStorage` store, `{ wrote, checks, request }`, entered by a plugin `onRequest` hook with
`enterWith`, the way the request's span is (0723). The hook is placed after the hooks that answer files and scripts,
so only routed requests get one, and returns at once unless the N+1 check is on (0751) or a data object with
replicas exists. A page's same-origin `fetch` line dispatched in process runs the app's pipeline inside the page's
request; `keepDataScope` puts the page's scope back afterwards, because Bun's `run` does not undo an `enterWith`
made inside it (measured on 1.5.0 for the span store, 0723).
