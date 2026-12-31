# 0647: Lazy chunks for the navigation script

**Status:** accepted, 2026-12-31. Applies [0612](0612-lazy-runtime-chunks.md) to the navigation script of
[0311](0311-navigation-script-and-body-replace.md). The `navigation script (gzip)` baseline stays **5,279** bytes; it
was not raised.

## Why

The navigation script had grown to 6,415 bytes gzipped (+21.5%, over the 10% budget of 5,807): the SPA deep-link
shell loader (0508), view transitions with named elements (0355), the color mode reapply after a swap (0464) and
smaller additions. Every page with `navigation` on downloads the script, but most pages run none of these.

## The chunks

| Chunk        | Module                   | Loaded                                                                     | Preloaded when                                  |
| ------------ | ------------------------ | -------------------------------------------------------------------------- | ----------------------------------------------- |
| `spa`        | `navigate/spa.ts`        | a page (at start, or fetched) carries the `whippet-spa` shell table        | the page is rendered for an SPA build (`--spa`) |
| `transition` | `navigate/transition.ts` | a swap where the page on screen or the next one has `data-transition-name` | the page's HTML has ` data-transition-name="`   |
| `colorMode`  | `navigate/color-mode.ts` | a swap to a page with the color mode script, before the swap               | the config has `colorMode`                      |
| `progress`   | `navigate/progress.ts`   | when a navigation starts, with progress on; the bar shows after 150 ms     | never: 150 ms is ample for a same-origin file   |

- **Same behaviour.** The script checks the cheap condition itself (an element id, a selector) and loads a chunk
  only when it is true; a page without the table, names or color mode never fetches one. The default cross-fade
  needs no chunk: the script calls `document.startViewTransition(update)` itself when there are no names, and only
  pairing named elements is in `transition`. The color mode chunk is awaited in the head merge's `before` step, next
  to new stylesheets, so the class is reapplied inside the swap as before and no frame shows the server's class.
  `aria-busy` stays in the script; the bar's chunk is fetched when the navigation starts and shown at 150 ms.
- **Failures degrade, never break.** A chunk that cannot load (offline) leaves the plain cross-fade, the server's
  class or no bar; the SPA loader fails like any other navigation (a full load), or at start leaves the fallback on
  screen as 0508 says.

## How it works

- `client/lazy.ts` holds `lazy`, now shared by `client/chunks.ts` and `client/navigate/chunks.ts`.
- `bundleWithChunks(entry, loader, what)` in `client/asset.ts` is the build of 0612 taken out of
  `bundleRuntimeFiles`; `bundleNavigationFiles()` calls it for `navigate/entry.ts` and `navigate/chunks.ts`, with the
  same content-hashed names, the same rewrite to `import("./<hash>.js")` and the same shared-module check.
- Chunks are served next to the script, `<path>/navigate/<hash>.js`, cached as `immutable`: same-origin module
  scripts, which `script-src 'self'` allows. `@whippetHead` now passes the page's HTML to the navigation slot, so it
  can add `<link rel="modulepreload">` for the chunks the page needs.
- `whippet build` writes `_whippet/navigate-chunks.json` beside `_whippet/navigate.js`; the production server reads
  both, `--static` copies each chunk to `<path>/navigate/<file>`, and `--compile` embeds it with the other build
  files. `vite build` inlines the dynamic imports, so its navigation script stays one file.
- `bench/run.ts` reports `navigation chunk <name> (gzip)` with a baseline of its own.

## Sizes

| File                      | Before | After |
| ------------------------- | -----: | ----: |
| Navigation script (gzip)  |  6,415 | 5,644 |
| Chunk `spa` (gzip)        |      — |   658 |
| Chunk `transition` (gzip) |      — |   391 |
| Chunk `colorMode` (gzip)  |      — |   483 |
| Chunk `progress` (gzip)   |      — |   423 |

The script is 6.9% over its baseline, inside the 10% budget.

## Rejected

- **Loading the transition chunk on every swap where the browser has the API.** Simpler, but it is nearly every
  swap in Chromium; the plain cross-fade is one call and stays in the script.
- **Loading view transitions only when the page names elements.** It would drop the default cross-fade on other
  pages, which 0355 turned on for every swap.
- **Making the viewport prefetch observer lazy.** About 100 bytes gzipped after the loader code; not needed to get
  under the budget.
