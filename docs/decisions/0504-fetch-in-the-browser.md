# 0504: `fetch` lines in the browser

**Status:** accepted, 2026-12-30. Part of [0014](0014-static-spa-and-client-fetch.md).

A client module with fetch lines exports `setup: (r) => fetches(r, [{ name, url, options }])`, with the indexes of
the URL and options functions. The runtime calls `setup` once when a root connects, **before** its effect first
applies, and passes `{ root, state, run, effect, release }`: its own `effect` and `release`, so the fetch module in
the page bundle tracks with the page's one signals instance (two copies of `signals.ts` would never see each other's
writes). What `setup` returns runs when the root leaves the page.

For each line, `src/client/fetch.ts` puts a result object into the root's reactive state and runs one effect that
reads the URL and options, tracking them:

- **First run:** the payload entry for the key, if any, becomes `data` or `error` with `pending: false`; otherwise
  `data` is `default` and, unless `immediate: false`, a request starts.
- **Later runs** (an input changed): a new request. The previous one is aborted (`AbortController`), and a sequence
  number drops any answer that arrives after a newer request started, so stale data never overwrites newer data.
- `refresh()` starts a request and resolves when it settles; with `dedupe: "defer"` it returns the running one.
- Requests send `accept: application/json`, the line's headers and its `credentials` (default `"same-origin"`).
  URLs are joined to `apiBase`; the origin must be the page's, `apiBase`'s or one listed in the payload tag's
  `origins`, otherwise the result is an error and nothing is sent.
- A status of 400 or more is `error: { status, message: "Request failed: 404 Not Found" }`; JSON that does not
  parse and network errors have status `0`. On an error `data` returns to `default`.
