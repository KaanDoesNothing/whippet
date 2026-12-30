# 0291: Locale routing, `Accept-Language` and the locale cookie

**Status:** accepted, 2026-12-30. Part of [0290](0290-i18n-config.md).

## Routing

The plugin registers every page once per locale: `pages/about.whip` answers `/about` (English, the default) and
`/de/about`; under `prefix`, `/en/about` and `/de/about`. No file is duplicated and the route table (0111) is
unchanged; only registration loops over the locales (`localizedRoutes`). The page's middleware, `@route` loads and
render run with its locale current (0293).

- A page file or folder named like a locale (`pages/de/...`) stops the server: its URLs would collide with the
  generated ones.
- Under `prefix`, `/` has no page and redirects (below). Unprefixed paths under `prefix` are 404s.
- A 404 or error page under `/de/...` is looked up by the path without its prefix, so `pages/docs/404.whip` answers
  `/de/docs/x`, and it renders in German.
- Server routes under `/api` are not localized. They, the live action endpoint and `render()` in a hand-written
  route run in the locale of the page that sent the request (its `Referer` path), else the cookie's, else the
  default (`refererLocale`), so `t()` works there too.
- `redirect()` and `requireSession` keep the paths they are given; a page that wants a localized redirect calls
  `redirect(localePath("/login"))`.

## Detection (`detect: true`)

Only `/` is ever redirected, never a deeper page: a link to `/de/about` is a choice of language in itself, and
redirecting deep links breaks sharing and crawling. On `/`:

1. the cookie `whippet_locale`, if it names a locale;
2. else `Accept-Language`, matched exactly, then by language (`de-AT` finds `de`, `pt` finds `pt-BR`), by quality;
3. under `prefix_except_default`, the default locale (or no match) serves `/` itself; under `prefix`, no match means
   the default.

The redirect is a `302` with `Vary: Accept-Language, Cookie`, and the `/` page carries the same `Vary` while `detect`
is on, so caches keep one answer per language. Crawlers and link-preview fetchers (a `User-Agent` containing `bot`,
`crawl`, `spider`, `slurp`, `facebookexternalhit`, `embedly`, `preview`, `lighthouse` or `headless`) are never sent by
language: they must see the page at the URL they asked for. The prerender pass sends neither `Accept-Language` nor a
cookie, so it is never redirected either (0296).

Without `detect`, `/` is the default locale's page (under `prefix`, it always redirects to the default).

## The cookie of an explicit choice

Arriving at `/de/about` from a search engine is not a choice; clicking the site's language switcher is. The cookie is
therefore set only when the visitor moves between locales inside the site: `detect` is on, the request's `Referer`
has the request's host, the referring page is in another locale, and the cookie does not already say so. It is
`whippet_locale=<locale>; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly`, plus `Secure` on https. It is not signed:
it holds a preference, and a forged value can only pick another of the site's locales.

This needs no endpoint and no client code: the switcher is ordinary links (`localePath(page.path, code)`). The default
`Referrer-Policy`, `strict-origin-when-cross-origin` (0202), sends the full same-origin URL. A site that sets
`no-referrer` loses the cookie but keeps everything else. A static host serves files, so it never sets the cookie or
detects a language.
