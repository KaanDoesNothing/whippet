# 0441: DevTools tracing in the app process, endpoints in the dev server

**Status:** accepted, 2026-12-30. Item 4 of [0013](0013-nuxt-parity-scope.md), with [0440](0440-devtools-panel.md).

## Two processes

`whippet dev` runs the app in a child process behind a proxy (0120). What only the app knows (route, file, loads,
component tree, routes) is recorded there; what only the proxy sees (every request and its time, actions, build
problems) is recorded in the dev server.

## The app process: `src/devtools/trace.ts`

- Off unless `enableTracing(root)` ran. Only `dev-child.ts` calls it, and only when the dev server passed its token
  (`WHIPPET_DEVTOOLS_TOKEN`). Until then every hook is one boolean check.
- Hooks: `traceRequest` wraps `answerPage` (pages and localized pages), `traceLoad` each `@route` section,
  `traceRender` the render, `traceComponent` every component render (`component()` in `server/component.ts`), so
  nested renders become children through `AsyncLocalStorage`. Layouts render after the page they wrap; the tree is
  re-nested so the outermost layout comes first. `recordRoutes` stores pages, server routes and global middleware at
  startup.
- Loaded data is kept as a JSON-safe preview (cut strings, arrays, objects and depth; dates as ISO; cycles and class
  instances by name). The last 50 traces are kept.
- Each traced page gets `Server-Timing: load;dur=…;desc="@route loads", render;dur=…, total;dur=…, trace;desc="<id>"`.
  The panel reads the id from the page's own navigation timing (`PerformanceServerTiming`), or from the latest
  fetch of the URL after smooth navigation; no tag or header rewriting is needed.
- `src/devtools/child.ts` answers `GET /__whippet/devtools/data?trace=<id>` with `{ trace, routes }` from an
  `onRequest` hook the app process adds, only with the token header. The proxy never forwards that path.

## The dev server: `src/devtools/server.ts`

- Owns `/__whippet/devtools/`: `panel.js`, `panel.css`, `state` (the app's data, the request log, problems) and
  `POST open` (open in editor via `Bun.openInEditor`, which reads `$VISUAL`/`$EDITOR`).
- Guard on every endpoint: a loopback peer address, a `Host` of `localhost`, `127.0.0.1` or `[::1]` (stops DNS
  rebinding), `Sec-Fetch-Site` same-origin or none, and an `Origin`, when sent, equal to the dev server's. `open`
  requires the `Origin`. It opens only a file that exists inside the project after resolving symbolic links;
  component ids get `.whip` or `.md`, `#Local` suffixes are dropped.
- The proxy logs pages, actions and `/api` requests (not assets): status, time to headers, `Server-Timing`, and for
  an action the component, instance and action name read from the request body, plus the new snapshot read from a
  clone of the answer. The last 100 are kept.

## Never in production

The panel, the endpoints and the token exist only in modules that `src/cli/dev.ts` imports. A test bundles what a
production app runs (`src/app.ts`, `src/cli/start.ts`) and checks it contains neither the endpoint path, the panel's
name nor the token variable; another checks that without tracing no `Server-Timing` is added.
