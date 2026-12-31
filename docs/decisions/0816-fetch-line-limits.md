# 0816: Time and size limits for server-side `fetch` lines

**Status:** accepted, 2026-12-31. Settles the first open trade-off of [0795](0795-request-surface-audit.md) and the
"Not changed" note of [0796](0796-fetch-line-redirects.md). Extends [0502](0502-fetch-options.md) and
[0503](0503-server-fetch-and-payload.md). Behaviour change for slow or large APIs.

## Problem

A server-side `fetch` line waited as long as its API took and read its whole answer into memory. A slow, stuck or
huge answer from a listed origin (or from the app itself) held the page render and the server's memory. 0795 kept
it, because a limit changes behaviour for slow APIs that work today; the user left the call to the safer default.

## Decision

- Two config keys under the existing `fetch` option, named per `docs/conventions.md`:
  - `fetch.timeout`: how long one line may take, answer, redirects and body included. Seconds or a duration
    string. Default **10 seconds**: longer than a healthy API takes, short enough that a stuck one does not hold
    the page for long.
  - `fetch.maxSize`: the largest answer a line reads. Bytes or a size string. Default **`"5mb"`**: far above a
    page's data, which also lands in the page's payload, far below what strains the server.
  - Both are checked at startup with the shared parsers (`whippet: fetch.timeout: ... is not a duration.`).
- A line's own `timeout` option replaces `fetch.timeout`. This is a new name in the existing options object (no
  new syntax); WHIP3025 knows it and `whippet check` types it as `number | DurationString`. It limits the
  server only: an earlier version also applied it in the browser, but that cost every page with a fetch line
  215 bytes gzipped (+15% of the fetch helpers, over their size budget), and a slow browser request only keeps the
  line `pending`, holding nothing of the server's. There is no per-line `maxSize`: the limit protects the server, not the line.
- One `AbortSignal.timeout` covers the line: it is passed to `fetch` for other origins, races the in-process
  dispatch (whose handler cannot be aborted from outside), and races each body read.
- The size is checked by `Content-Length` first, then by counting bytes as they arrive, since a chunked answer has
  none; a larger answer is cancelled, never buffered whole.
- Both end in the line's normal error path: `error: { status: 0, message }` with
  `No answer from <origin> within 10 s (fetch.timeout).` or `The answer is larger than 5 MB (fetch.maxSize).`,
  and `data` falls back to `default`. The page renders its error state.
- A non-2xx answer's body is now cancelled instead of left unread.

Tests: `packages/whippet/test/fetch/limits.test.ts`; the option in `compile.test.ts` and `check.test.ts`.
