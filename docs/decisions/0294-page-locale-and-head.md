# 0294: `page.locale`, `page.alternates` and the head

**Status:** accepted, 2026-12-30. Part of [0290](0290-i18n-config.md). Extends
[0161](0161-markdown-pages-and-page-prop.md) and [0214](0214-head-and-seo.md).

## Decision

`PageInfo` gains two fields:

- `locale: string | null`: the page's locale; `null` without `i18n`;
- `alternates: readonly { locale, path, url }[]`: the page in every locale, in config order, then `x-default` (the
  default locale's version); `url` is absolute under `site.url`, or `null` without it; `[]` without `i18n`.

`page.path` stays the request path (`/de/about`), so `page.url`, the canonical, is the localized URL: each language
version is canonical for itself, as search engines expect with `hreflang`.

`@whippetHead` adds, for localized pages with `site.url`, a `<link rel="alternate" hreflang="…" href="…">` per
alternate (absolute URLs, as required) and `og:locale` (written with `_`, as in `pt_BR`). Without `site.url` no
`hreflang` links are written, as no canonical is (0214). A site without `i18n` keeps its exact head.

## `<html lang>`

`@whippetHead` sits inside `<head>` and cannot set an attribute of `<html>`, and rewriting the layout's markup after
rendering would take the element away from its author. The layout writes it:

```pug
html(lang={page.locale ?? "en"})
```

The Internationalization guide shows this line, and the example site uses it. The 404 and error pages of a localized
path get `page.locale` too.

## Not done

- No `og:locale:alternate`: few consumers read it, and the `hreflang` links carry the same information.
- `render()` in a hand-written route has no `PageInfo` (0214), so it gets no `hreflang` links; `t()` works there.
