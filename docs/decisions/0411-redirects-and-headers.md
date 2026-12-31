# 0411: Redirect and header rules

**Status:** accepted, 2026-12-30. Security-relevant.

Rules run in one `onRequest` hook right after the security headers, before health checks, static files, routing and
the cross-site check, so a redirect applies to every path, files included.

- `redirect: "/new"` or `{ to, status }`; the status defaults to 307 (as in Nitro) and must be a redirect status. A
  `to` ending in `/**` on a pattern ending in `/**` keeps the rest of the path. The query string is kept unless `to`
  has its own. The rest is rebuilt from non-empty segments, so `/old//evil.example` becomes `/new/evil.example`, never
  the protocol-relative `//evil.example`; backslashes are escaped.
- `headers` are added through Elysia's `set.headers`, like the security headers: a response that sets the same header
  keeps its own value. Prerendered files served by the built app (0165) are answered before the plugin and do not get
  rule headers; the guide says so.
