# 0742: Early hints as `Link` headers

**Status:** accepted, 2026-12-31. Item 2 of [0020](0020-next-wave.md).

## What Bun offers

`103 Early Hints` lets a server name the stylesheets and scripts a page needs before the page itself. Node's
`http` module has `response.writeEarlyHints()`; `Bun.serve`, which Elysia runs on, has no way to send an
informational response in Bun 1.5 (checked in its types and docs: a `fetch` handler returns one `Response`). So
Whippet cannot send a real `103` itself.

## What Whippet does instead

Every page response carries a **`Link` header** built from the head it was rendered with: the page's stylesheets
(`rel=preload; as=style`), module scripts (`rel=modulepreload`: the runtime, the navigation script, the client
bundle), other scripts (`as=script`, such as the stream script of 0741), module preloads of runtime chunks, and
font preloads (`as=font; crossorigin`, as fonts are always fetched in CORS mode). Only paths of the site itself are
announced, at most twelve entries, and no inline styles or scripts.

- **Streamed pages** (0741) send their headers with the shell, before any deferred load has finished, so the
  header arrives as early as a `103` would after the loads that are not deferred.
- **CDNs turn it into early hints.** Cloudflare's Early Hints caches the `Link` headers of HTML responses and answers
  later requests for the page with a `103` before it reaches the server; Fastly and others do the same. This gives
  the "before the loads run" behavior at the edge, which is where most of the latency is.
- Pages render their head after the loads that are not deferred, so without a CDN the hint cannot come earlier than
  those loads. Moving slow loads to `defer()` is how a page gets its head out early.

## Not chosen

- **A header computed from the route alone, before loads run.** The head depends on what renders (a live component
  adds the runtime), and there is no response to put a header on until the loads ran; only a real `103` could carry
  it. When Bun adds informational responses, the same `linkHeader()` value can be sent as a `103` at route match.
- **Running the server on `node:http`** to get `writeEarlyHints`: the whole framework is built on `Bun.serve` and
  Elysia.
