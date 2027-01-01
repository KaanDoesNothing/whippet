---
title: Head and SEO
description: Titles, descriptions, Open Graph tags and canonical links from @route loads, site.url, sitemap.xml and robots.txt.
imports:
  Snippet: ../../../components/Snippet.whip
---

Search engines and link previews read a page's title, description, canonical address and Open Graph tags. A Whippet page sets them with `@route` loads of a few known names, or with the same keys in a Markdown page's frontmatter. There is no special syntax.

::Snippet(file="examples/site/app/pages/about.whip")

## How it works

### Title and description

- `load title` becomes `page.title` in every layout above the page. A Markdown page uses its frontmatter `title`, else its first `#` heading.
- `load description` becomes `page.description`; in Markdown, the frontmatter `description`.
- `load image`, or the frontmatter `image`, is the preview image for link previews.

ESLint does not report these loads as unused in pages, because the router reads them; nor a `locales` load ([translated content](/guides/internationalization#translated-content)).

### The layout writes the head

The layout writes `<title>` itself, so it decides the site name and the separator, and `@whippetHead` writes the rest:

::Snippet(file="examples/site/app/pages/_layout.whip")

For an about page with a description and an image, and `site.url` set, the head then holds:

::Snippet(file="framework/head-output.txt")

- The meta description and `og:description` come from `description`.
- The canonical link and `og:url` are `site.url` followed by the path, without the query string. They need `site.url`, because a server behind a proxy cannot know its public address.
- `og:image` is made absolute against the page's address.

`@whippetHead` also links the page's styles and, on a page with a live or client component, the browser runtime. A page with such a component whose layouts write no `@whippetHead` renders, but the component does nothing; `whippet dev` warns once per page, and the ESLint rule `whippet/require-head` reports a layout whose `head` lacks it.

A layout that needs other tags, such as `robots`, writes them from `page`, which holds all of these values, plus the frontmatter.

### Articles and locales

`og:type` is `website` unless the page's `og` load (or a Markdown page's frontmatter `og`) gives a `type`. For `type: "article"`, the same value may carry `publishedTime` and `modifiedTime` (a `Date` or a date string), `author` (a name, a profile URL, or a list of them) and `tags`, written as `article:published_time`, `article:modified_time`, one `article:author` and one `article:tag` each:

::Snippet(file="examples/magazine/app/pages/articles/[slug].whip")

The keys of `og` are also the props of a generated preview image's template, so the same load can name the kicker of the image and the author of the article. `page.type` and `page.article` hold what was read.

With `i18n`, `og:locale` is the page's language with a region, as Open Graph writes it: `pt-BR` is `pt_BR`, and a language without a region gets its most likely one, so `fr` is `fr_FR` and `en` is `en_US`. Name the region in `i18n.locales` (`"fr-CA"`) when it is another.

### sitemap.xml

With `site.url` set, `/sitemap.xml` lists every page without route parameters and every path `prerender.routes` lists, as full URLs.

When `whippet build` prerenders (see [Prerendering](/guides/prerendering)), it writes `dist/public/sitemap.xml` from the pages it wrote, links it followed included, so a static host serves it too. A `public/sitemap.xml` of your own always wins.

### robots.txt

`site.robots` serves `/robots.txt`: `true` lets every crawler fetch everything, or give `rules`. A `Sitemap:` line points at `/sitemap.xml` while the sitemap is on (`sitemap: false` leaves it out).

::Snippet(file="framework/config-robots.ts")

In production that config answers:

::Snippet(file="framework/robots-output.txt")

- `whippet build --static` writes `dist/public/robots.txt` as production sees it.
- A `public/robots.txt` of your own always wins, as a plain file:

::Snippet(file="framework/robots.txt")

### Preview images

A page can also get a generated preview image from a template: see [Open Graph images](/guides/open-graph-images).

## Options

### site.url

::Snippet(file="framework/config-site.ts")

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `site.url` | string | none | `"https://example.com"` |
| `site.sitemap` | `{ exclude }` or `false` | on with `site.url` | `{ exclude: ["/admin/*"] }` |
| `site.robots` | `true` or `{ rules, sitemap, indexable }` | off | `true` |

`sitemap.exclude` leaves paths out, with a final `*` matching the rest of the path; `sitemap: false` turns the sitemap off.

### Links outside a request

Jobs, tasks and listeners have no request, so they cannot ask it for the site's address. `siteUrl(path)` from `whippet-lang/app` builds an absolute link from `site.url`, keeping its base path: with `site: { url: "https://example.com" }`, `siteUrl("/issues/42")` is `"https://example.com/issues/42"`. Use it for links in emails sent from a [job](/guides/queues-and-jobs), and in scripts that call `loadConfig(root)` first, such as one that writes feeds. Without `site.url` it answers a `http://localhost` link (the port from `PORT`, else 3000) in development and tests, and throws in production, naming the missing option.

## Security

- Every value is escaped.
- An image address that is not `http` or `https` is left out.
- **Outside production** (`NODE_ENV` other than `production`) `robots.txt` disallows everything, and every response carries `X-Robots-Tag: noindex, nofollow`, so a preview or staging server is not indexed by accident. A staging server that runs in production mode sets `indexable` from its own environment, as above.
- Each robots rule's paths must start with `/` or `*` and be on one line, so a value cannot add lines of its own.

## Limits

- `title`, `description` and `image` must each be a string.
- An `og` type that is not a word like `article` or `video.movie` is ignored; the article tags are written only for `type: "article"`.
- A relative image without `site.url` is left out.
- A page with no description, no image and no `site.url` gets no tags at all.
