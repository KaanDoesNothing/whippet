# 0509: The SPA example and its tests

**Status:** accepted, 2026-12-30. Items 4 and 5 of [0014](0014-static-spa-and-client-fetch.md).

## Example

`examples/spa` is a small blog: a list of posts with paging (`` fetch list = `/posts?page=${page}` ``), a post page
(`posts/[id].whip`, `` fetch post = `/posts/${params.id}` ``), an About page, a not-found page and a `noscript`
message. Its API, `examples/spa/api/server.ts`, is plain `Bun.serve` with CORS: the backend does not have to be
Whippet. `apiBase` defaults to `http://localhost:4319` and is replaced at build time with
`WHIPPET_PUBLIC_API_BASE`.

## Tests

- `packages/whippet/test/fetch/`: parsing, WHIP3025/3026/3009/3015/3008, block placement and the generated client
  module; `whippet check` types; the server fetch in a real app (data rendered, one in-process request, `pick`
  keeping private fields out of the HTML, escaped payload at the end of the body, `lazy`, `server: false`,
  `immediate: false`, errors, cookies only with `credentials: "include"`, refused origins, `ssr: false`,
  `connect-src`); the
  shared URL and payload rules, config checks, SPA shells and the fallback table.
- `examples/spa/test/spa.e2e.ts`, in Chromium, served by a static host with a 200.html fallback under
  `script-src 'self'; style-src 'self'; connect-src 'self' <api>` and failing on any violation:
  pending then data; a page change that aborts the request it replaces (the aborted request is seen as failed, and
  its late answer never shows); the error state and retry; navigation without a reload; a deep link through
  `200.html`; an unknown post's 404; JavaScript off (shell and noscript message, no API request); and a `--static`
  build that hydrates from its payload and navigates between prerendered pages without one API request.

## Gaps

- `params` in server-rendered text of a shell shows its placeholder (see [0508](0508-spa-build.md)).
- The runtime and navigation budgets are exceeded by parallel work, not by this one
  ([0505](0505-fetch-and-blocks-in-the-page-bundle.md)).
- Payload files next to prerendered pages were not written ([0503](0503-server-fetch-and-payload.md)).
