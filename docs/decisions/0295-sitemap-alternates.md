# 0295: Locale alternates in `sitemap.xml`

**Status:** accepted, 2026-12-30. Part of [0290](0290-i18n-config.md). Extends [0215](0215-sitemap.md).

## Decision

With `i18n`, the sitemap lists every page in every locale (`/`, `/de`, `/about`, `/de/about`, ...), and each `<url>`
names its versions with `<xhtml:link rel="alternate" hreflang="…" href="…"/>`, `x-default` included, under the
`xmlns:xhtml` namespace, which is the format search engines document.

- `sitemap.exclude` patterns are matched against the path without its prefix and against each localized path, so
  `"/login"` leaves out `/login` and `/de/login`, while `"/de/*"` leaves out only the German pages.
- An alternate is written only when the sitemap lists that URL too, so an excluded version is never announced.
- `prerender.routes` paths are expanded per locale as well; a path that already has a prefix is moved to each locale.
- The `sitemap.xml` of a prerendered build is written from the pages actually written, with the same rule.
