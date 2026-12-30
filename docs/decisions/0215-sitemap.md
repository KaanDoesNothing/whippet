# 0215: `sitemap.xml`

**Status:** accepted, 2026-12-30. Implements the sitemap part of item 3 of
[after milestone 9](../plans/after-milestone-9.md), with `site.url` from [0214](0214-head-and-seo.md).

## Decision

When the config has `site.url` and a pages directory, `/sitemap.xml` is served and lists, as absolute URLs:

1. every page without route parameters (the same list prerendering starts from, 0164);
2. every path `prerender.routes` lists (an array, or the function, called once on the first request).

`site.sitemap.exclude` leaves paths out, with `prerender.exclude`'s patterns (exact, or a prefix ending in `*`);
`site.sitemap: false` turns the route off. The list is computed on the first request and kept for the process,
like collections (0163); a failed computation is retried on the next request.

**Built sites.** When `whippet build` prerenders, it writes `dist/public/sitemap.xml` from the pages it actually
wrote, crawled links included, minus `exclude`. The running server then answers from that file (public files win
over routes, 0113), and a static host serving `dist/public` gets the sitemap too. A `public/sitemap.xml` the
project ships itself always wins and is never overwritten.

Only `<loc>` is written: `lastmod`, `changefreq` and `priority` are optional, and search engines ignore the last
two. The XML escapes every URL.

## Not done

- `robots.txt` is not generated: it is one static file, and `public/robots.txt` already serves it. The docs show
  one with a `Sitemap:` line.
- No sitemap index for sites with more than 50,000 URLs.
- A Markdown page cannot opt out by frontmatter; `exclude` covers it.
