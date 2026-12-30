# 0290: The `i18n` option

**Status:** accepted, 2026-12-30. Implements item 6 of [after milestone 9](../plans/after-milestone-9.md). The first of
records 0290 to 0297, which together describe internationalization.

## The problem

Sites need pages in several languages: one set of templates, one URL per language, messages per language, and the
right signals for search engines. Nuxt's `@nuxtjs/i18n` is the model the plan names. Whippet must do it without new
template syntax and without duplicating page files.

## Decision

A plugin and config option, checked at startup like `site.url` (0214):

```ts
i18n: {
  locales: ["en", "de"], // BCP 47 tags; each one is also its URL prefix
  defaultLocale: "en", // unprefixed URLs, and the fallback for missing messages
  strategy: "prefix_except_default", // the default; or "prefix"
  messages: "./app/locales", // the default
  detect: false, // the default; see 0291
}
```

- A locale must be a lowercase language followed by optional parts (`en`, `de`, `pt-BR`). Two locales that differ
  only in case, a `defaultLocale` outside `locales`, an empty list or an unknown strategy stop the server.
- Only Nuxt's two common strategies. `prefix_and_default` (both `/about` and `/en/about` for the default) serves
  duplicate content; `no_prefix` (the locale only in a cookie) gives one URL several languages, which search engines
  cannot index. Both can be added later without changing the others.
- Locales are routed by URL prefix only. A domain per locale (`example.de`) is not done: it needs a public origin per
  locale in `site.url`, and the sitemap and `hreflang` links would have to follow.
- `whippet build` bundles the catalogs in `app/locales` (`localeFiles`), as it bundles only the default `api` and
  `middleware` directories (0216). Another `messages` directory works in development and with an existing app.

The rest of the design: routing and detection in [0291](0291-locale-routing-and-detection.md), catalogs and the
message format in [0292](0292-message-catalogs-and-format.md), `t()` in templates in
[0293](0293-t-in-templates.md), `page.locale` and the head in [0294](0294-page-locale-and-head.md), the sitemap in
[0295](0295-sitemap-alternates.md), prerendering in [0296](0296-prerender-per-locale.md), typed keys in
[0297](0297-typed-message-keys.md).

No new dependency: `Intl.PluralRules` and `Intl.NumberFormat` come with Bun.
