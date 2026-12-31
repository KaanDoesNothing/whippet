# 0612: Lazy runtime chunks

**Status:** accepted, 2026-12-31. Part of the runtime size work ([0610](0610-runtime-size-audit.md)). Keeps
[0191](0191-serving-the-runtime.md)'s content-hashed files and [0363](0363-csp-in-every-browser-suite.md)'s strict CSP.

Code that only some pages use, or that is only needed after a server answer, leaves the runtime's core and becomes
a **chunk**: a separate, content-hashed module fetched the first time a page needs it.

## The chunks

| Chunk       | Module                | Loaded                                                                 | Preloaded by `@whippetHead` when the HTML has |
| ----------- | --------------------- | ---------------------------------------------------------------------- | --------------------------------------------- |
| `dialog`    | `dialog-modal.ts`     | when the page has a `dialog[data-w-modal]`, at start or once added     | ` data-w-modal`                               |
| `view`      | `view.ts`             | with the first request of a live component; after `load` on live pages | (prefetched after `load`)                     |
| `notice`    | `notice.ts`           | after `load` on live pages; on the first notice                        | (prefetched after `load`)                     |
| `upload`    | `upload.ts`           | when a bound file input changes                                        | ` type="file"`                                |
| `colorMode` | `color-mode-store.ts` | when a component declares `store colorMode`                            |                                               |
| `clock`     | `clock-store.ts`      | when a component declares `store clock`                                |                                               |

- `dialog`: the core still opens and closes modals itself (`openModal`, the Escape leave animation), so `show` and
  the animator's `::backdrop` animation stay synchronous. The chunk opens modals as they are inserted, gives focus
  back and wraps Tab (0273, 0323). The core opens modals present when it first sees one, as before.
- `view`: saving and restoring focus, selection, scroll and typed values around a morph. It is only used when an
  answer arrives, so it loads in parallel with the request (`Promise.all`); the answer never waits on its own. Input
  counting stays in the core (`preserve.ts`) because it must run from the start.
- `notice`: shown when the server cannot be reached, and then its chunk could not be fetched either; so live pages
  fetch it once the page has loaded, off the critical path. Show and hide go through one memoized load, so they keep
  their order.
- `colorMode` and `clock`: until the chunk loads, the store holds the value the server rendered with
  (`{ preference: "system", value: "light" }`, `{ now: null }`), which is what the page shows before any script ran.

## How it works

- `client/chunks.ts` lists the chunks, one `name: lazy(() => import("./file"))` line each. From source (unit tests,
  Vite's dev server) these are plain dynamic imports. `lazy` memoizes the load and tries again after a failure.
- `bundleRuntimeFiles()` (`client/asset.ts`) bundles each chunk on its own, names it `<sha256 prefix>.js`, then
  bundles the core with `chunks.ts` rewritten to `import("./<hash>.js")`, kept external. A relative dynamic import
  resolves against the core's own URL, `<path>/runtime/<hash>.js`, so the loader needs no configuration and the
  chunk is a same-origin module script, which `script-src 'self'` allows. The core's hash covers the chunk names.
- A chunk imports nothing the core holds state in: it receives what it needs (`effect`, the modal state, the input
  record). `bundleRuntimeFiles` fails the build when a chunk bundles a source file the core also bundles, since the
  page would then hold two copies of it. Type-only imports are fine.
- `createRuntimeAsset` serves the chunks next to the core, cached as `immutable`. `script(html)` adds
  `<link rel="modulepreload">` for chunks whose marker is in the page's HTML (only real attributes match: escaped
  text cannot hold a quote), so their first use does not wait for the network.
- `whippet build` writes `_whippet/runtime-chunks.json` (name, file, code) beside `_whippet/runtime.js`; a
  production server reads both, `whippet build --static` copies each chunk to `<path>/runtime/<file>`, and
  `--compile` embeds them like every other build file. `vite build` (0476) bundles the runtime with code splitting
  off, so its dynamic imports are inlined and its runtime stays one file.
- `bench/run.ts` reports `runtime chunk <name> (gzip)` for each chunk, with a baseline of its own.

## Rejected

- **`Bun.build({ splitting: true })`.** Bun 1.5 then adds a module preload helper to the entry (about 600 minified
  bytes, with a CSP nonce lookup) and moves modules shared by the core and a chunk into a third file the core imports
  statically, which is a second request on every page. Building chunks as independent entries avoids both, and the
  shared-module check keeps them independent.
- **Loading every chunk at start.** Saves nothing on the network for pages that never use them.
- **Making the store persistence lazy.** A persisted store must be restored before the first bindings apply, or the
  page shows the initial value first; it stays in the core (about 300 bytes gzipped).
- **Making `modifiers.ts` or `morph.ts` lazy.** Handlers decide `preventDefault` synchronously, and client blocks
  morph synchronously.
