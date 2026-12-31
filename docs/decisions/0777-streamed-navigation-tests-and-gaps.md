# 0777: Streamed navigation: tests, measurements and gaps

**Status:** accepted, 2026-12-31. Closes item 3 of [0021](0021-loop-wave-three.md) (records 0775 and 0776). Its
gaps are closed by records 0800 to 0804; see [0805](0805-streaming-polish-tests-and-gaps.md) for what is left.

## Measurements

On the development machine (Ryzen 7 5800, Windows, Bun 1.5.0), with `bun bench/run.ts --check` passing:

- `navigation script (gzip)`: 5,793 bytes, +9.7% on its 5,279 baseline (5,644 before this item). The baseline was
  not raised. About 14 bytes of the 10% budget are left; the next addition to the script needs a chunk or a
  decision to raise it.
- `navigation chunk late (gzip)`: 1,421 bytes, new, without a baseline. Fetched the first time a navigation meets a
  streamed page; pages that never stream never load it.
- `browser runtime (gzip)`: 10,687 bytes, unchanged within a few bytes.
- e2e, `examples/navigation` `/report` (figures after 800 ms, development mode): the shell is on screen well under
  600 ms after the click (asserted), the figures after about 800 ms.

## Tests

- `test/streaming/plugin.test.ts`: a navigation request gets the stream, with `x-whippet-stream: 1`, the shell first
  and ending in `<!--w:s-->` (once, before every chunk), within 120 ms of a 150 ms load; crawlers, prerendering,
  cache rules and `http.stream: false` still get whole pages.
- `test/streaming/units.test.ts`: `mayStream` for navigation and prerendering; a chunk carries only the payload
  entries the shell did not have, as an escaped attribute; a page without `@whippetHead` writes one payload with the
  late entries.
- `test/fetch/server.test.ts`: a client component with a `fetch` line in the shell and in late content: the shell's
  payload has page 1, the chunk only page 2, the API is called twice, and `pick` still keeps private fields out.
- `test/client/navigate.test.ts`: `fetchPage` resolves at the end of a streamed shell whose comment is split across
  two network pieces, with the rest still open; `completeChunks`; the `late` chunk is built and served.
- `examples/navigation/test/navigation.e2e.ts` in Chromium under `script-src 'self'` and `style-src 'self'`, failing
  on any violation:
  - the report's shell shows with its `@pending` content before the load ends, without a full load, focus on the
    heading and the title announced; `@catch` shows for the failing load; the figures then replace the pending
    message in place; the client component in the late content shows the server's `fetch` result and the browser
    never requests `/api/greeting`; the live component in it connects and answers a click;
  - navigating away while the figures load, and from one streamed page to another with the same block ids: nothing
    of the first page lands, a second later either;
  - back to a whole streamed page comes from the cache without a request; back to one left early fetches it again
    and fills it in;
  - the navigated report passes axe; without JavaScript the shell shows with the pending message.
- Unchanged and passing: `examples/site` streaming, `examples/spa`, `examples/todo` runtime.

`server/stream.ts`, `server/fetch.ts` and `server/defer.ts` keep full line coverage. The DOM parts of
`client/navigate/late.ts` and `client/stream.ts` run only in the browser tests, as the rest of navigation's DOM code
(0317).

## Gaps

- **Scroll on back or forward to a page fetched again**: the saved position is applied when the shell shows, so it
  stops short when the pending content is shorter than the content. The browser's own restoration has the same
  limit on a streamed full load.
- **A `#hash` target inside late content** is not scrolled to or focused when it arrives; focus goes to the main
  heading of the shell.
- **The `late` chunk is not preloaded**: the first navigation to a streamed page waits for it after the response
  headers (one request to a same-origin, `immutable` file). Preloading it on pages that link to streamed pages would
  need the server to know which links stream.
- **Scripts written inside a block's content** are moved with it, not recreated; only the scripts the tail adds
  (runtime, client bundles) are recreated so they run. Whether an author's script inside late content runs is not
  tested, on a full load or after a navigation.
- **A prefetched streamed page** keeps its response open until it is clicked or dropped from the prefetch cache
  (30 s); its late loads run on the server either way, as before.
- **The script budget** is nearly used up (see above).
