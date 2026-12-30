---
title: Head and SEO
description: Titles, descriptions, Open Graph tags and canonical links from @route loads, site.url and sitemap.xml.
imports:
  Snippet: ../../../components/Snippet.whip
---

Search engines and link previews read a page's title, description, canonical address and Open Graph tags. A Whippet page sets them with `@route` loads of a few known names, or with the same keys in a Markdown page's frontmatter. There is no special syntax.

## Title and description

::Snippet(file="examples/site/app/pages/about.whip")

- `load title` becomes `page.title` in every layout above the page. A Markdown page uses its frontmatter `title`, else its first `#` heading.
- `load description` becomes `page.description`; in Markdown, the frontmatter `description`.
- `load image`, or the frontmatter `image`, is the preview image for link previews.

Each must be a string. ESLint does not report these loads as unused in pages, because the router reads them.

## The layout writes the head

The layout writes `<title>` itself, so it decides the site name and the separator, and `@whippetHead` writes the rest:

::Snippet(file="examples/site/app/pages/_layout.whip")

For an about page with a description and an image, and `site.url` set, the head then holds:

::Snippet(file="framework/head-output.txt")

- The meta description and `og:description` come from `description`.
- The canonical link and `og:url` are `site.url` followed by the path, without the query string. They need `site.url`, because a server behind a proxy cannot know its public address.
- `og:image` is made absolute against the page's address. A relative image without `site.url`, or an address that is not `http` or `https`, is left out.
- A page with no description, no image and no `site.url` gets no tags at all.

Every value is escaped. A layout that needs other tags, such as `robots`, writes them from `page`, which holds all of these values, plus the frontmatter.

## site.url

::Snippet(file="framework/config-site.ts")

## sitemap.xml

With `site.url` set, `/sitemap.xml` lists every page without route parameters and every path `prerender.routes` lists, as full URLs. `sitemap.exclude` leaves paths out, with a final `*` matching the rest of the path; `sitemap: false` turns it off.

When `whippet build` prerenders (see [Prerendering](/guides/prerendering)), it writes `dist/public/sitemap.xml` from the pages it wrote, links it followed included, so a static host serves it too. A `public/sitemap.xml` of your own always wins.

## robots.txt

`robots.txt` is one static file: put it in `public/` and point it at the sitemap.

::Snippet(file="framework/robots.txt")
