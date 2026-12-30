# 0161: Markdown pages, frontmatter `layout`, and the layouts' `page` prop

**Status:** accepted, 2026-12-30. Amends [0112](0112-layouts-and-not-found.md) ("layouts get no props"), which
left a page-to-layout title channel for this milestone.

## Markdown pages

`app/pages/**/*.md` are pages with the naming rules of `.whip` pages (decision 0111): `about.md` is `/about`,
`docs/index.md` is `/docs`, `404.md` is a not-found page, `_`-prefixed files are not routes. `[slug].md` is
accepted but rarely useful, because a Markdown page cannot read its parameters. A `.md` and a `.whip` file for one
route are the existing "same route" startup error. Layouts stay `.whip` files: a layout needs `@children`.

## The `page` prop

Every layout of a file route receives exactly one prop, `page: PageInfo` (a type exported by `whippet-lang`):

```ts
interface PageInfo {
  title: string | null; // see below
  path: string; // the request's URL path
  frontmatter: Readonly<Record<string, unknown>>; // .md pages; {} for .whip pages
  headings: readonly { depth: number; text: string; id: string }[]; // .md pages; [] for .whip pages
}
```

**Title:** a `.whip` page's `@route` load named `title` (when it is a string), else a `.md` page's frontmatter
`title`, else its first `#` heading, else `null`.

Why this mechanism: it needs **no new syntax**. A `.whip` page already has a place for request-time data
(`@route`), and `load title = post.data.title` reads naturally; a Markdown page already has metadata (its
frontmatter). Rejected: a `@head` section or a `title` directive (new syntax for one value), `export const title`
(impossible in `.whip`), and passing the page's whole route data to layouts (it would couple every layout to the
load names of every page). A layout that does not declare the prop ignores it; the page itself still gets no
props. The router computes `page` after every `@route` ran and before rendering, so the order of 0112 holds.

## Frontmatter `layout`

`layout` has **no routing meaning**: Markdown pages nest in `_layout.whip` files exactly like `.whip` pages, so
there is one layout mechanism. The key is ordinary data that reaches layouts as `page.frontmatter.layout`, so a
layout can switch on it (`@if page.frontmatter.layout === "wide"`). Rejected: naming a layout file in the
frontmatter (a second, path-based layout system that `.whip` pages would not have) and `layout: false` (a page
without its layouts has no document around it).

**Update (after milestone 9):** `PageInfo` also has `description`, `image` and `url`, set the same way as `title`; see
[0214](0214-head-and-seo.md). `error.whip` is no longer a route; see [0213](0213-error-pages.md).
