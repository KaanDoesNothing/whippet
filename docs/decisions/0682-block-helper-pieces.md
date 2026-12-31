# 0682: Block helpers share the runtime's URL checks and load rare parts as pieces

**Status:** accepted, 2026-12-31. Concerns the client block helpers of [0505](0505-fetch-and-blocks-in-the-page-bundle.md) and
applies the rules of [0612](0612-lazy-runtime-chunks.md) and [0613](0613-runtime-core-contract.md) to them. The
`client block helpers (gzip)` baseline stays **3,228** bytes; it was not raised.

## Why

`bench:check` failed: the block helpers (`whippet:template`, in the page bundle of every page with a client-rendered
`@if`, `@for` or `@match`) had grown to 4,041 bytes gzipped, 25% over the baseline. Measured with the metafile of
`Bun.build`, the growth came from the joining of runtime attributes of [0671](0671-events-and-bindings-on-calls.md)
(`server/forward.ts`, 650 minified bytes) and the tag checks of [0673](0673-dynamic-tags.md) (`server/tag.ts`, 635),
and the bundle also carried a copy of the URL checks (`server/url.ts`, 979) that the runtime's core already has.

## Decision

- **The URL checks come from the runtime.** The core exports every export of `server/url.ts` (`export *`, about 45
  gzipped bytes on the core). When a page bundle imports that file, `resolvePageModules` (`client/bundle.ts`, also
  used by `bench/run.ts`) and the Vite build (`vite/scripts.ts`) resolve it to a module that re-exports those names
  from the runtime's URL, which the bundle already imports `register` from. The page keeps one copy, the one the
  core uses. No state is involved: the checks are plain functions.
- **Dynamic tags are a piece.** `$w.tag` and `$w.isVoid` left `whippet:template` for `whippet:template-tag`. The
  code generation of a client block writes `$wt.tag(...)` and `$wt.isVoid(...)`, and the client module imports
  `* as $wt` only when one of its blocks has a `{expr}(attrs)` element.
- **Joining runtime attributes is a piece.** `attrs` became `spreadAttrs(entries, join?)`; the server's `attrs`
  passes `joinRuntime` from `server/forward.ts`, so server output is unchanged. A client block writes
  `$w.attrs([...], $wj)` and its module imports `joinRuntime as $wj` from `whippet:template-spread` only when a
  block has an element with a spread, the only elements that call `attrs`. Blocks cannot hold component calls
  (WHIP3026), so a `Forward` never reaches them, but a spread may still bring a `data-w-on` onto an element that has
  one, and those still join.
- The compiler knows both statically: the writer of a client block collects the pieces it used (`Writer.pieces`),
  and `clientModule` emits the imports, as it does for `whippet:animate` and `whippet:fetch`.

The pieces are bundled into the page's one client script with the rest, so they need no request, CSP change or
preload of their own. `bench/run.ts` reports `client block dynamic tags (gzip)` and `client block spread joins
(gzip)` for them.

## Sizes

| Entry                               | Before |  After |
| ----------------------------------- | -----: | -----: |
| `client block helpers (gzip)`       |  4,041 |  3,108 |
| `client block dynamic tags (gzip)`  |      — |    431 |
| `client block spread joins (gzip)`  |      — |    546 |
| `browser runtime (gzip)` (the core) | 10,502 | 10,546 |

## Rejected

- **Raising the baseline.** Most pages with a client block have neither a dynamic tag nor a spread in it.
- **Lazy chunks loaded with `import()`.** `attrs` and `tag` run synchronously inside a render function, and the
  compiler knows which modules need them, so a static import in the page bundle is simpler and costs no request.
- **Passing the URL checks through `BlockHost`.** `attrs` is shared with the server and called from render
  functions, not from `renderBlocks`; an import from the runtime needs no change to it.
