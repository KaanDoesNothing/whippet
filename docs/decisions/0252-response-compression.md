# 0252: Response compression

**Status:** accepted, 2026-12-30. Item 5 of [after milestone 9](../plans/after-milestone-9.md).

## Decision

`src/server/compress.ts` compresses responses with **Brotli, zstd or gzip**, picked from `Accept-Encoding`:
codings with `q=0` are refused, `*` covers codings not named, and ties go to Brotli, then zstd, then gzip
(smallest output first). Bun 1.5 has all three without a dependency: `Bun.gzipSync`, `Bun.zstdCompressSync` and
`brotliCompressSync` from `node:zlib`. `CompressionStream` also accepts `"brotli"` and `"zstd"` in Bun 1.5, which
streamed HTML can use later.

What is compressed: HTML, CSS, JavaScript, JSON (including `+json` types), XML, SVG, plain text, CSV and Markdown
bodies of **at least 1 KB**. Not compressed: smaller bodies, binary types, `text/event-stream`, responses that
already have `Content-Encoding` or `Content-Range`, `204`, `206` and `304`, and `Cache-Control: no-transform`.
Every eligible response gets `Vary: Accept-Encoding`, compressed or not, so shared caches keep the variants apart.
A strong `ETag` becomes weak when the body is encoded. `HEAD` gets the headers a `GET` would, without compressing.

Levels: per request Brotli 5, zstd 3, gzip 6; at build time ([0254](0254-precompressed-build-output.md)) Brotli 11,
zstd 19, gzip 9. Measured on a 70 KB docs page: Brotli 5 gives 8.4 KB in 0.18 ms, gzip 6 gives 9.4 KB in 0.12 ms,
zstd 3 gives 9.5 KB in 0.07 ms, and Brotli 11 gives 7.4 KB in 2.2 ms.

Where it runs:

- The plugin's global `mapResponse` hook compresses every `Response` from pages, `render`, errors and the app's
  own routes. Elysia runs it for route and error responses.
- Responses answered in `onRequest` (public files, extracted styles, prerendered pages, the browser runtime)
  never reach `mapResponse`, so they compress themselves: files through `fileResponse`
  ([0253](0253-http-caching.md)), the runtime through `compressResponse` directly.
- `http: { compress: false }` turns compression off for dynamic responses, the runtime and `public/`. Extracted
  stylesheets and prerendered pages still use the variants the build wrote.

## Not covered

- 404 pages for URLs that match no route: Elysia does not run `mapResponse` for them. They are small.
- Values a route returns that are not a `Response` (strings, objects Elysia serialises): compressing them would
  mean duplicating Elysia's own mapping. Return a `Response` (`Response.json(...)`) to have JSON compressed.

## Security

Compressing a page that holds a secret next to text an attacker controls allows BREACH-style guessing. Whippet
puts no secret in HTML: sessions are in an encrypted cookie, cross-site checks use `Origin`, and live snapshots are
signed for one identity rather than secret. An app that writes its own secrets (CSRF tokens, API keys) into pages
that echo request input should set `http: { compress: false }` or mask those values. No other security behaviour
changes: the security headers set in `onRequest` are kept on compressed responses (tested).
