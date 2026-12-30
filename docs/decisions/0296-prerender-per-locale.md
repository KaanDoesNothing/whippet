# 0296: Prerendering every locale

**Status:** accepted, 2026-12-30. Part of [0290](0290-i18n-config.md). Extends [0164](0164-prerender-entries.md) and
[0165](0165-prerender-output-and-serving.md).

## Decision

`planPrerender` expands every planned path (static pages and `prerender.routes`) to each locale, so a build writes
`about/index.html` and `de/about/index.html` from one page file. `prerender.exclude` applies to each localized path.

- Prerender requests carry no `Accept-Language`, cookie or `Referer`, so `detect` never redirects them and no cookie is
  set: every file is the page at its own URL.
- Under `prefix`, `/` is a redirect, not a page, so it is not prerendered. A static host needs its own redirect from
  `/` to the default locale; the running server answers it itself.
- Crawling follows the language switcher's links too; they are already planned.
