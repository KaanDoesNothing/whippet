# 0924: `og:type` per page, article tags, and `og:locale` as `fr_FR`

**Status:** accepted, 2027-01-01. Finding 7 of [0910](0910-content-dogfooding-findings.md); the user left the call
to Claude. Extends [0214](0214-head-and-seo.md) and [0294](0294-page-locale-and-head.md).

## Problem

`@whippetHead` always wrote `og:type` `website` and `og:locale` as the bare tag (`fr`), and had no
`article:published_time` or `article:author`. A layout could not replace them, because `@whippetHead` writes its
own, and two `og:type` tags confuse link previews.

## Decision

- **The page's `og` value carries them**, as the finding proposed:
  `load og = { type: "article", publishedTime, modifiedTime, author, tags }`, or the same under `og:` in a Markdown
  page's frontmatter. `og` is already the value a page gives link previews (the generated image's props, 0467), so no new load name and no syntax; a load
  named `article` was rejected because pages commonly load their own `article` (the magazine does).
- `type` is any Open Graph type word (`website`, `article`, `profile`, `video.movie`); anything else is ignored.
  Only `type: "article"` writes details: `article:published_time` and `article:modified_time` as ISO 8601 (from a
  `Date` or a parsable string), one `article:author` per name and one `article:tag` per tag. `PageInfo` gains
  `type` and `article`, so a layout can read them.
- The keys still reach the image template as props when they are plain values (`type`, a string `author`); dates and
  lists never did. A template that does not declare them ignores them.
- **`og:locale` is `language_REGION`.** The locale's own region when it has one (`pt-BR` → `pt_BR`), else its
  likely region from `Intl.Locale#maximize()` (`fr` → `fr_FR`, `en` → `en_US`). No new config key: a site whose
  French is Canadian names `fr-CA` in `i18n.locales`, which also gives its URLs that prefix.

## Limits

- No `og:locale:alternate` (0294's reason stands: the `hreflang` links say the same).
- `profile`, `book` and other types get no type-specific tags.

Tests: `packages/whippet/test/router/server-routes.test.ts` ("an og load with type article ...", "og:locale is
language_REGION ..."); the magazine's French article test in `examples/magazine/test/pages.test.ts`.
