# 0419: Route rules in `whippet build`

**Status:** accepted, 2026-12-30.

`prerender: true` in a route rule prerenders matching pages; `prerender: false` keeps them out. A page's own
frontmatter `prerender` still wins, then the rules, then the build mode. A rule with `prerender: true` makes a build
prerender (in the `marked` mode, without crawling) even when the config has no `prerender` option, unless the config
says `prerender: false`. Exact patterns (`/blog/hello`) are added as paths even when their page has parameters.
`prerender: false` patterns without `*` also become crawl exclusions (`/admin/**` excludes `/admin` and `/admin/*`);
patterns with a `*` in the middle apply to the listed pages only, not to crawled links.
