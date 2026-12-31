# 0471: Whippet's own modules stay imports on the server

**Status:** accepted, 2026-12-30. Item 7 of [0013](0013-nuxt-parity-scope.md) (Vite support).

## Decision

Under Vite's SSR, templates and the app's server code must share one `whippet-lang/runtime`, and Whippet's modules
import `bun` and ship TypeScript. Vite externalizes a dependency by itself only when it resolves into `node_modules`
and ends in `.js`, unless the exact id is listed in `ssr.external`. So the plugin lists every entry point of the
package, read from its `exports`, in `ssr.external`: the SSR module runner hands `whippet-lang/...` to Bun.

`vite build --ssr` does not apply that list to Rolldown, so `resolveId` marks the same ids external when the
environment is a server one and the mode is `build`. The server bundle then imports `whippet-lang/runtime` and
`whippet-lang/vite` at runtime, as in development. A first build without this bundled 142 modules of Whippet, with
`import.meta.url` paths that pointed at the bundle.
