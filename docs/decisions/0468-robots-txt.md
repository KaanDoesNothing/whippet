# 0468: Generated `robots.txt`, and no indexing outside production

**Status:** accepted, 2026-12-30. Part of [0460](0460-built-in-extras.md). Replaces "`robots.txt` is not generated"
in [0215](0215-sitemap.md).

## Decision

`site.robots: true | { rules, sitemap, indexable }`, off by default, next to `site.sitemap`.

- `/robots.txt` is a route, so a project's `public/robots.txt` (answered before routes, 0113) always wins.
- `rules` are groups of `userAgent` (one or several) with `allow` and `disallow` paths; default one group for `*`
  allowing `/`. A group without paths gets `Disallow:` (allow everything, explicitly).
- `Sitemap: <site.url>/sitemap.xml` while the sitemap is on (`sitemap` overrides).
- Paths must start with `/` or `*`, and no value may hold a line break or control character, so the config cannot
  inject lines; checked at startup.
- **`indexable`** defaults to production (`NODE_ENV=production`, the plugin's `production`). When not indexable,
  `robots.txt` is `User-agent: *` / `Disallow: /` and every response, files included, carries
  `X-Robots-Tag: noindex, nofollow`. Development servers exposed through a tunnel and preview deployments are then
  not indexed by accident, as nuxt-robots does. A staging server running in production mode sets `indexable` from
  its own environment.
- `whippet build --static` writes `public/robots.txt` as production sees it, unless the project has one. A server
  build does not: a file in `public/` would win over the route, and the same build may run as staging.
