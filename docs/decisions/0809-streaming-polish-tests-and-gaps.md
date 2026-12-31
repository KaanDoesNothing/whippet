# 0809: Streaming polish: tests, measurements and gaps

**Status:** accepted, 2026-12-31. Closes item 2 of [0022](0022-loop-wave-four.md) (records 0800 to 0804).

## Measurements

On the development machine (Ryzen 7 5800, Windows, Bun 1.5.0):

- `navigation script (gzip)`: 5,680 bytes, +7.6% on its 5,279 baseline (5,793, +9.7%, before this item). The
  baseline was not raised; about 125 bytes of the 10% budget are left ([0804](0804-navigation-script-headroom.md)).
- `navigation chunk late (gzip)`: 1,799 bytes (1,421 before), now with a baseline. The new `fields` chunk:
  324 bytes, with a baseline. The other chunks and the browser runtime are unchanged.
- The `late` chunk costs one round trip on a first streamed navigation that no prefetch or preload covered: about
  60 ms at 50 ms of latency, 110 ms at 100 ms ([0803](0803-preloading-the-late-chunk.md)).

## Tests

- `examples/navigation` has a `/chapters` page: a short shell whose late content (two 2,500 px sections, an
  element `#chapters-end` and `script(src="/late.js")`) arrives after 600 ms, or `?delay=`. The test server
  records requests whose client went away (`request.signal`).
- `examples/navigation/test/navigation.e2e.ts`, in Chromium under the strict policy, failing on any violation, in
  a 400 px tall window:
  - a navigation to `/chapters#chapters-end` shows the shell with focus on the heading, then scrolls to the target
    and focuses it when it arrives; after a wheel scroll during the wait, neither scroll nor focus moves;
  - a full load of `/chapters#chapters-end` ends at the target with `:target`; with a wheel scroll during the
    wait, it stays where the visitor scrolled and the element keeps its id;
  - back to `/chapters` after a full load emptied the cache: the shell shows with its pending content, and the
    saved position (over 4,000 px) is reached once the chapters arrive; after a wheel scroll during the wait, it
    stays where the visitor put it;
  - a hovered, unclicked link to `/chapters?delay=6000`: the server sees the client go within about 3 seconds of
    the shell, and a click then fetches it again; a link clicked right after its hover uses the prefetch, late
    content and all, with one request;
  - hovering a link to a streamed page loads the `late` chunk, and the click then requests no chunk; a streamed
    page links the chunk as a module preload, a page that does not stream does not;
  - the script inside the late content runs once on a full load and once after a navigation.
- `test/client/navigate.test.ts`: `pageCache` (size, age at the limit, oldest out first), `hashId`, the chunk list
  with `fields`, and the preload markers (`late` on block markers, `fields` on real fields only, nothing for
  escaped text or `<inputs>`).
- `test/streaming/units.test.ts`: a load still running when the visitor leaves finishes, the read ends, and the
  tail is never written.
- Unchanged and passing: `examples/site` streaming, `examples/spa`, `examples/todo` runtime, and the rest of the
  navigation suite (persisted player, back/forward copies with typed values, CSP).

`server/stream.ts` keeps full line coverage. The DOM parts of `client/navigate/late.ts`, `fields.ts` and
`client/stream.ts` run only in the browser tests, as the rest of navigation's DOM code (0317).

## Gaps

- **Other browsers.** The full-load behaviour relies on the browser scrolling to a late target itself; Chromium
  does, and is the only browser in the suite. Firefox and Safari retry the fragment while parsing too, by the HTML
  standard, but this is not tested.
- **`:target` after a skipped jump** does not match the late target on a full load (its id comes back at `load`,
  after the browser looked for it).
- **Deferred loads are not cancelled** when the client leaves; they finish and their result is dropped
  ([0802](0802-prefetched-streams-are-let-go.md)). _Closed by [0825](0825-request-cancellation.md): `ctx.signal`._
- **The 3 second hold** is a fixed number, not an option. A slow reader's click after it fetches the page again.
- **The `late` chunk** is still fetched after the headers on the first navigation from a page that does not stream,
  when no prefetch ran (`prefetch: false` without `data-prefetch`, or a click quicker than the press).
- **The visitor's take-over** is input-based (`wheel`, `keydown`, `touchstart`, `pointerdown`); scrolling by
  dragging the scroll bar counts through `pointerdown`, a scroll started by assistive technology without those
  events does not.
