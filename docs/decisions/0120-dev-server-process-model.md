# 0120: How `whippet dev` reloads: a fresh server process behind a small proxy

**Status:** accepted, 2026-12-30. Implements `whippet dev` from [0004](0004-full-framework-scope.md) and option
(c) of [0031](0031-bun-loader.md).

## The problem

After a change the app must run the new code. Bun 1.5.0 keeps every imported module for the life of the process,
and its `.whip` loader is a plugin, which `--hot` and `--watch` do not follow (0031). We checked the in-process
options on Windows:

- **Cache-busting imports** (`import("./page.whip?v=2")`) give a fresh copy of that one module only. Its own imports
  (components, layouts, `.ts` helpers) stay cached under their original URLs, so an edited component is not picked
  up. Bun has no public API to evict a module (`require.cache` only covers CommonJS).
- **`server.reload({ fetch })`** swaps the handler of a running `Bun.serve`, but the new handler still imports the
  cached modules.
- **`bun --hot`** reloads on `.ts` changes only, as 0031 found.

## Decision

`whippet dev` runs two processes:

1. **The dev command** (`src/cli/dev.ts`) listens on the public port for the whole session. It watches the project
   with one recursive `fs.watch` (`.whip`, `.md`, `.ts`, `.tsx`, `.mts`, `.js`, `.mjs`, `.json`, `.css` and
   everything under `public/`; not `node_modules`, `dist`, `.whippet` or dot folders), waits 80 ms for a burst of
   changes to end, and then starts one rebuild. Rebuilds never overlap; changes during one cause exactly one more.
2. **The app process** (`src/cli/dev-child.ts`), started with `bun` for every rebuild. It registers the `.whip`
   loader, imports every `.whip` file of the project so that compile errors show before any request, builds the
   app (config, `createApp`, `app/server.ts`, see [0121](0121-app-server-ts.md)), listens on a free port of
   `127.0.0.1` and reports `{ type: "ready", port }` or `{ type: "error", problems }` over Bun's IPC channel. It
   exits when the channel closes, so it never outlives the dev command.

The dev command forwards every request to the current app process and keeps doing so until the next one is
ready, so a page requested during a rebuild gets the previous version rather than an error. `Host` is passed on
unchanged, so absolute URLs and the cross-site check (0102) see the address in the browser.
`Accept-Encoding` is dropped, so pages arrive uncompressed and can be changed.

**Reloading pages.** HTML responses (`Content-Type: text/html`, not `HEAD`, 204, 304 or empty) get
`<script type="module" src="/__whippet/dev/client.js">` before `</body>` (else `</html>`, else at the end). The
script is a file, not inline code, so pages with a `script-src 'self'` policy still reload. It opens an
`EventSource` on `/__whippet/dev/events`, which sends `hello` with the build number on connect and `reload` after
each rebuild. A `hello` with a different number than the first one (the stream reconnected after missing an event)
also reloads. Other responses pass through untouched. Nothing of this exists outside `whippet dev`: the production
server never sees the proxy.

**Error overlay.** When a template does not compile or the app fails to start, the dev command keeps the previous
app process for assets and answers page navigations (`Sec-Fetch-Dest: document`, or `Accept: text/html` without
it) with an overlay: status 500, each problem's title and text (the code frames of `WhippetCompileError`, or a
stack) escaped into `<pre>`, and the reload script. The next successful rebuild sends `reload`, so the overlay
disappears by itself. When the running app crashes, every request gets the overlay until the next change.

## Why a process and not in-process reloading

- **Correct by construction:** a new process sees exactly the files on disk. No partial cache eviction, no
  stale component behind a fresh page, no leaked intervals or database handles from the previous app.
- **Robust to user code:** a crash, an infinite loop at import time or a `process.exit()` in the app does not take
  the dev command down, and the overlay can explain it.
- **Cost:** a rebuild starts Bun and imports Elysia again: about 120 ms for `examples/site` on the Windows test machine, well below
  the time it takes to switch to the browser. The proxy adds a local hop per request, in development only.

## Gaps

- WebSocket upgrades are not forwarded yet; live components (milestone 5) will add that if they use WebSockets.
- The app process's output goes straight to the terminal; the overlay for a crash points there instead of quoting
  it.
- A change to `public/` restarts the app like any other change. Serving `public/` from the dev command could skip
  that; it is not worth a second code path for 120 ms.
