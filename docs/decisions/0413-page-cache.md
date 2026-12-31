# 0413: Whole-page caching from route rules

**Status:** accepted, 2026-12-30. Security-relevant: read before changing.

`swr: 600`, `isr: 3600 | true` and `cache: { maxAge, swr, staleMaxAge, varies, ignoreCookies }` cache whole `GET`
responses of pages and server routes in the `cache` mount, through the same core as `cached()` (coalescing,
stale-while-revalidate). `swr: n` is `cache: { maxAge: n }`; `isr: n` is the same; `isr: true` keeps the page until
the next build or `invalidate("pages")`. Entries are keyed by path, sorted query string, the `varies` headers and the
build id, so a deploy never serves pages rendered by old templates. With i18n the locale is part of the path.

A cached answer is only ever one that any visitor could have received:

1. **Personal requests bypass the cache entirely**, for reading and writing: any `Authorization` header, or any
   cookie not listed in `ignoreCookies`. A signed-in visitor always carries the session cookie, so they always get a
   fresh page. Their response gets `Cache-Control: private, no-store`, so no shared cache downstream keeps it.
2. **Only safe responses are stored:** a `200`, `text/html` or `application/json`, without `Set-Cookie` in the
   response and without a cookie written through Elysia's jar while handling the request (a session started by a
   load, a flash message, the locale choice cookie).
3. **Pages with live components are never stored** (0414).
4. Only a `GET` fills the cache; a `HEAD` may read it.

A cache hit skips page loads _and middleware_. Middleware that refuses requests by something other than cookies or
`Authorization` (an IP allowlist, a header) must not sit under a cache rule; the guide's Security section says so.

Responses carry `X-Whippet-Cache: HIT | STALE | MISS | BYPASS`, and cached ones `Vary: Cookie, Authorization`. No CDN
headers are added: `s-maxage` on a page that varies by cookie is easy to get wrong in a CDN, so an app that wants one
sets `headers: { "cache-control": "..." }` in the same rule, knowingly.
