# 0214: Head and SEO: `description`, `image` and `site.url`

**Status:** accepted, 2026-12-30. Implements the head half of item 3 of
[after milestone 9](../plans/after-milestone-9.md). Extends [0161](0161-markdown-pages-and-page-prop.md).

## The problem

Pages need a `<title>`, a meta description, Open Graph tags and a canonical link. 0161 already gives layouts
`page.title`, from a `@route` load named `title` or a Markdown page's frontmatter. The plan suggested a typed
`@head`-style API; the brief says not to add syntax without need.

## Options

1. **A `@head` section** in pages: new syntax, a new AST node, formatter, ESLint and shadow TypeScript work, for
   data that `@route` can already return.
2. **A `head` load returning an object** (`load head = { title, description }`): no syntax, but a second way to
   set the title next to `load title`, and an object whose shape the compiler cannot check.
3. **More named loads**, as `title` already is: `load description = ...` and `load image = ...`, or the same keys in
   frontmatter. No syntax, one rule to learn, and each value is typed where it is written.

## Decision

Option 3, the least invasive.

- `PageInfo` gains `description` and `image` (a `@route` load with that name when it is a string, else the
  frontmatter key) and `url`, the canonical absolute URL: `site.url` followed by the request path, without the
  query, or `null` when the config has no `site.url`.
- **`@whippetHead` writes the tags**, before the styles, for file routes: `meta name="description"`,
  `link rel="canonical"`, `og:title`, `og:description`, `og:url`, `og:image`, `og:type` (`website`) and
  `twitter:card` (`summary_large_image` with an image, else `summary`). Every value is escaped. A page that has
  no description, no image and no `site.url` gets **no** tags, so existing sites keep their exact output.
- `<title>` stays the layout's: `title {page.title ?? "My site"}`. Writing it automatically would take control of
  the site name and separator from the layout, and a layout may already write one.
- `og:image` is made absolute against the page's URL; an image that cannot be made absolute (a relative path
  without `site.url`) or is not `http(s)` is left out, because link previews need absolute URLs.
- `site` is a new plugin and config option: `site: { url, sitemap? }`. `url` must be an `http(s)` URL without a
  query, fragment or credentials; a trailing slash is removed. It is required for canonical and `og:url` because a
  server behind a proxy cannot know its public address from the request.
- The ESLint rule `no-unused-state` treats `description` and `image` loads in pages as read, like `title`.

Layouts that want other tags (`robots`, `og:locale`) write them from `page`, which holds every value.

## Not done

- No per-page canonical override and no `noindex` flag; a page that needs them can be excluded from the sitemap
  and its layout can write the tags from `page.frontmatter`.
- Pages rendered with `render()` in a hand-written route get no tags: they have no `PageInfo`.
