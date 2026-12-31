# 0472: Compile errors in Vite's error overlay

**Status:** accepted, 2026-12-30. Item 7 of [0013](0013-nuxt-parity-scope.md) (Vite support).

## Decision

A template that does not compile raises a `ViteCompileError` (an `Error`) from `load`, with the fields Vite's overlay
reads: `message` (the file, the count, the first code and message), `id`, `plugin: "whippet"`, `frame` (every
error's code frame, as `whippet check` prints them) and `loc` (the first error, line from 1, column from 0 as Rollup
counts). The diagnostics stay on it. Warnings go to `this.warn` with their frame.

A plain object passed to `this.error` reached callers as that object, not an `Error`, so the class is needed.

A failed server render is the server's to show. `overlayPage(error, base?)` returns a development page that loads
`/@vite/client` and appends Vite's `ErrorOverlay` with the error's fields; the message is HTML-escaped and the JSON
has `<` escaped. The Vite app example answers `500` with it in development and a plain `500` in production.
