# 0477: Vite's dev server in `whippet dev`

**Status:** accepted, 2026-12-30. Item 7 of [0013](0013-nuxt-parity-scope.md) (Vite support).

## Decision

`whippet dev` replaces the app process on every change ([0120](0120-dev-server-process-model.md)), so Vite cannot
live there. The app process reports the config's `vite` value and `path` in its `ready` message; the dev command then
starts Vite's dev server once (`src/vite/dev.ts`) and keeps it across restarts. Vite listens on a loopback port of its
own with the base `<path>/vite/`, and the dev command passes it these requests on the app's origin:

- `<path>/runtime/vite.js`: the browser runtime. Served at this URL, the runtime reads its endpoint (`<path>`) from
  `import.meta.url` as it does from `<path>/runtime/<hash>.js`, so live components keep working.
- `<path>/vite/client/page.js?m=<id>=<file>...`: one page's client modules (`<file>.whip?whippet-client`), registered
  with the runtime, which is imported by its absolute URL so both are one module instance. Only `.whip` files that
  exist inside the project are imported, whatever the URL names.
- everything else under `<path>/vite/`, Vite's client among it.

The app links these instead of its `Bun.build` bundles only when `vite` is on, it is not production, and
`WHIPPET_VITE_DEV=1`, which the dev command sets; any other server keeps the Bun bundles. Vite's plugin runs with
`reload: false`: `whippet dev` reloads the page once the new app is ready, and a reload from Vite could come first.

Vite's client opens its socket to Vite's port, so a strict Content Security Policy (`connect-src 'self'`) blocks hot
updates; the scripts still load from the app's origin and pages work. The push and navigation scripts stay on Bun in
development.
