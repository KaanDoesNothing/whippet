# 0746: Streaming and CDN caching: measurements, tests and gaps

**Status:** accepted, 2026-12-31. Closes item 2 of [0020](0020-next-wave.md) (records 0740 to 0745).

## Measurements

On the development machine (Ryzen 7 5800, Windows, Bun 1.5.0):

- **Benchmark** `http GET /stream first bytes (50 ms load deferred, br)`: 0.104 ms ±8.6% from request to the first
  compressed piece, for a page in two layouts whose only load takes 50 ms. Sent whole, the same page takes at least
  the 50 ms. The entry is new, so `bench:check` reports it without a baseline; the existing HTTP entries stayed within
  tolerance.
- **e2e, `examples/site` `/status`** (a 600 ms check, development mode, Brotli, over a real socket): first bytes after
  1.8 ms, whole page after 602 ms.

## Tests

- `test/streaming/plugin.test.ts`: the shell (with pending content, footer and stream script) arrives before the slow
  load; chunks follow their markers; `@catch` and the default message on failure, logged, with the stream going on;
  nested blocks wait for their markers; gzip piece by piece; whole pages for navigation, crawlers, prerendering, cache
  rules, `http.stream: false` and pages without deferred loads; the stream script's URL and caching.
- `test/streaming/units.test.ts`: parsing and errors, WHIP3032 and WHIP3026, load names, the shadow, rendering
  without a stream, the no-`@whippetHead` fallback, late runtime tags, cancelling, `Link` headers, Brotli, zstd and
  gzip streams.
- `test/streaming/cdn.test.ts`: rule tags and model reads in `Surrogate-Key` and `Cache-Tag`, a model write and
  `invalidate(tag)` purging the page cache and calling the purger, a failing purger, option checks, header length.
- ESLint (`WhipAwait`, scope of the loaded value and `defer`), Prettier, and `whippet check` on `examples/site`.
- `examples/site/test/streaming.e2e.ts` in Chromium under `script-src 'self'`: first bytes against the whole page,
  the pending message then the result in place, no CSP violation; with JavaScript off, the layout keeps its order
  and the pending message shows.

New modules have full line coverage (`server/defer.ts`, `server/stream.ts`, `server/stream-script.ts`;
`server/cache-tags.ts` all but the logged storage failure).

## Gaps

- **No real `103 Early Hints`**: `Bun.serve` cannot send one (0742). `Link` headers stand in, which CDNs convert.
- **Without JavaScript, deferred content never shows** (0741). Crawlers get whole pages by `User-Agent`; a person
  with JavaScript off sees the `@pending` content.
- ~~**Smooth navigation waits** for every deferred load: it reads the whole page before swapping, so it gets the page
  whole. Streaming into a navigation would need the navigation script to parse a partial document.~~ Closed by
  [0775](0775-streamed-navigation.md).
- **`@await` is not available in live components** (WHIP3032) or in client-rendered blocks (WHIP3026).
- **Spans**: late content renders after the `render` span has ended, so its time shows only in the request span,
  which ends when Elysia reports the response; the stream may still be sending then.
- ~~**`fetch` lines inside late content** are not pre-filled from the server.~~ Closed by
  [0776](0776-fetch-payload-in-late-content.md).
- **Tags are per model**, not per row, and raw SQL reads are untagged (0743). `invalidate("pages")` does not purge a
  CDN. The Cloudflare, Fastly and Bunny purgers follow their documented APIs but were never called against a real
  account.
- **The purger is awaited** by the write that triggered it (0744); a slow CDN API slows writes unless the purger has
  a timeout, as the documented examples do.
