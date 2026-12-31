---
title: Caching and route rules
description: "routeRules for cached pages (swr, isr), redirects, headers, CORS and prerendering, and cached() for functions and server routes."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Route rules set behaviour by path in `whippet.config.ts`: cache whole pages, redirect old addresses, add headers, open an API to other sites, or prerender a folder. `cached()` from `whippet-lang/storage` caches one function or server route. Both keep their entries in [storage](/guides/storage), under the `cache` mount.

::Snippet(file="framework/config-route-rules.ts")

## How it works

### How route rules match

A key is a path. `*` (or `:name`) stands for one segment and a final `**` for the rest of the path, including nothing: `/blog/**` matches `/blog`, `/blog/hello` and `/blog/2026/hello`. Every rule that matches applies. Where two rules set the same thing, the more specific one wins: more literal segments first, then a pattern without `**`, then fewer `*`. So `"/blog/drafts/**": { cache: false }` turns off the cache that `/blog/**` turned on, and headers from both rules are combined.

With internationalization, `/blog/**` also covers `/de/blog/...`.

### Cached pages

`swr: "10m"` keeps a rendered page for ten minutes. A request after that gets the stored page at once while a fresh one renders in the background (stale-while-revalidate). `isr: 3600` does the same with seconds; `isr: true` keeps the page until the next build or until you invalidate it. Server routes under a rule are cached the same way.

Every answer says what happened in `X-Whippet-Cache`:

::Snippet(file="framework/cache-headers.txt")

Entries are keyed by path and query string (in any order), so `/blog?page=2` is cached apart from `/blog`. A new build never serves pages of the old one. When many requests for one page arrive together, it renders once.

`invalidate("pages", "/pricing")` drops one page with all its query strings, `invalidate("pages")` every cached page.

### Cached functions and server routes

`cached(fn, options)` returns a function with the same arguments that keeps its results for `maxAge`:

::Snippet(file="framework/cached-function.ts")

It works on a server route handler too. The key is then the request's path and query; when the result is the same for everyone, give a `key`:

::Snippet(file="framework/app/api/products/index.ts")

## Options

Route rules:

| Setting     | Type                                                 | Effect                                                                  |
| ----------- | ---------------------------------------------------- | ----------------------------------------------------------------------- |
| `swr`       | seconds, `"10m"` or `true` (60 s)                    | Cache GET answers, serve stale while revalidating.                      |
| `isr`       | seconds, `"1h"` or `true` (until next build)         | The same, for pages that change rarely.                                 |
| `cache`     | `false` or `{ maxAge, swr, staleMaxAge, varies, ignoreCookies }` | Full control; `false` turns caching off for a finer path.   |
| `redirect`  | `"/new"` or `{ to, status }`                         | Redirect, 307 by default. A `to` ending in `/**` keeps the rest of the path. |
| `headers`   | `{ "name": "value" }`                                | Added to answers that do not set the header themselves.                 |
| `cors`      | `true` or `{ origin, methods, allowHeaders, exposeHeaders, credentials, maxAge }` | Answers preflights and adds CORS headers. |
| `prerender` | `true` or `false`                                    | Prerender matching pages in `whippet build`, or never.                  |
| `render`    | `"server"` or `"client"`                             | `"client"`: render only the page's shell; its `fetch` lines run in the browser. See [static and SPA output](/guides/static-and-spa). |
| `ssr`       | `true` or `false`                                    | Nuxt's name for `render`: `ssr: false` is `render: "client"`.           |

`cache.varies` adds request headers to the key, such as `["accept-language"]`. `cache.ignoreCookies` names cookies that do not change the page, such as analytics cookies (see Security).

`cached()` options: `name` (needed for an anonymous function), `maxAge` (default 60 seconds), `swr` (default `true`), `staleMaxAge`, `key`, `varies`, `storage` (the mount, default `"cache"`), `bypass(...args)` and `shouldStore(value)`. Results must be JSON or a `Response`.

## Security

::Callout(title="A cached page is one any visitor could get" tone="warning")
  Requests with a cookie or an `Authorization` header never read or fill the page cache: a signed-in visitor always gets a fresh page, marked `Cache-Control: private, no-store`. A page is only stored when it is a `200` HTML or JSON answer that set no cookie, and **never when it contains a live component**: its snapshot is signed for one visitor and expires. Cookies listed in `ignoreCookies` do not count, so list only cookies the page never reads.

- A cache hit skips the page's loads **and its middleware**. Do not put a cache rule on pages that middleware guards by anything other than the session or `Authorization`, such as an IP allowlist.
- `cached()` with a request keeps visitors apart the same way: a request with a cookie or `Authorization` is computed fresh, unless `varies` names `cookie` or `authorization`. With your own `key`, the key alone decides: never cache something personal under a key that does not name the person.
- `cors: true` lets any site read the answers, without cookies. `credentials: true` needs a list of origins. CORS does not lift the cross-site check: another site still cannot `POST` to your app unless `crossSite.allowOrigins` names it.
- Redirect targets come from your config; a rest of the path (`/**`) can never turn into an address on another site.

## Limits

- Prerendered pages are files answered before route rules run, so they do not get rule headers.
- No CDN headers are added. To let a CDN cache a page, set `cache-control` in the rule's `headers` yourself, and make sure the CDN keys on cookies.
- Entries in the memory driver live in one process. With several servers, mount `cache` on Redis so they share it.
- A page with a live component is rendered on every request. Move the live part to its own page to cache the rest.
