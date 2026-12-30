# 0164: Which pages prerender, and how dynamic routes are listed

**Status:** accepted, 2026-12-30. Decides the `entries` question of item 4 of [milestone 4](../plans/milestone-4.md)
without new syntax.

## The problem

0004 and the milestone plan say a page lists its dynamic routes "through an `entries` export". A `.whip` file has
no way to export a value, and adding one (an `entries = expr` line in `@route`, or an `@entries` section) would be
new syntax for a build-time concern.

## Decision: the config plus crawling, no new syntax

1. **Static pages:** every page without route parameters.
2. **Listed paths:** `prerender.routes` in the config: an array, or a function (possibly async) that runs inside
   the built app, so `routes: async () => (await content("blog")).map((p) => "/blog/" + p.slug)` works.
3. **Crawling:** every same-site `<a href>` of a prerendered page is prerendered too (on by default; `crawl: false`
   turns it off). Links to files (a last segment with an extension), other origins, query strings and fragments
   are not followed. A blog index that links to its posts therefore prerenders them without any list; `routes`
   covers pages that nothing links to.
4. `prerender.exclude`: exact paths, or prefixes ending in `*`.

**Per page:** a `.md` page's frontmatter `prerender: true` opts it in even when the build does not prerender
everything, and `prerender: false` keeps it out of a prerendered build. `.whip` pages have no flag (it would be new
syntax); `exclude` covers them. **Globally:** `prerender: true` or `{ routes, exclude, crawl }` in the config, or
`whippet build --prerender` for one build; `prerender: false` turns it off unless the flag is given.

Rejected: an `entries` export (impossible in `.whip`), a `@route` line (syntax), and a per-page map in the config
(a second list of pages that can drift from the files).
