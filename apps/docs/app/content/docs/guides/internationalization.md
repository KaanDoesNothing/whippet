---
title: Internationalization
description: "Pages in several languages: locale URLs, message catalogs, t(), language detection and hreflang."
imports:
  Snippet: ../../../components/Snippet.whip
---

One set of pages, served in every language of the site: `/about` in English, `/de/about` in German. Messages live in one catalog per language, templates read them with `t()`, and the head tells search engines about each version. There is no new template syntax.

::Snippet(file="framework/config-i18n.ts")

## How it works

Every page file is served once per locale; nothing is copied. A page folder named like a locale, such as `pages/de/`, stops the server, because its addresses would collide with the generated ones. A 404 or error page under `/de/...` is the one for the same path without `/de`, rendered in German.

### Catalogs

One file per locale: `app/locales/en.json`, `app/locales/de.json`, or a `.ts` file with a default export. Keys nest, and templates name them with dots: `cart.items`.

::Snippet(file="framework/locales-de.json")

- `{name}` inserts a parameter. Numbers are formatted for the locale: `12345` is `12,345` in English and `12.345` in German.
- `{count, plural, =0 {...} one {...} other {...}}` picks a form by the exact number first, then by the language's plural rules (`zero`, `one`, `two`, `few`, `many`, `other`). `#` is the number.
- `{role, select, admin {...} other {...}}` picks by value. Both need an `other` option.
- To write a brace, quote it: `'{'`. Two apostrophes are one apostrophe.

A key missing in German comes from the English catalog; a key missing in both is shown as the key itself, so the gap is visible. A message that does not parse fails the first request that loads its catalog, naming the file and the key.

### Messages in templates

Import `t` from `whippet-lang/i18n`. It reads the language of the request being answered, so components need no prop for it:

::Snippet(file="examples/site/app/pages/about.whip")

- In `@route`, `t` is the schema builder, so loads use `translate`, the same function under another name. A translated `title` or `description` load reaches the head as usual.
- In a live component `t` is the schema builder everywhere, template included, so import `translate` there too. Importing `t` from `whippet-lang/i18n` into a component with `@server` is [WHIP2008](/errors/whip2008).
- `locale()` is the current language, for `Intl` formatters: `new Intl.DateTimeFormat(locale()).format(date)`.
- `localePath(path)` is `path` in the current language; `localePath(path, "de")` in German.

### The layout: lang and a language switcher

`@whippetHead` sits inside the head, so it cannot set the language of the document. The layout does, from `page.locale`, and builds the switcher from `locales()` and `page.path`:

::Snippet(file="examples/site/app/pages/_layout.whip")

- `page.locale` is the page's language (`null` without `i18n`), and `page.alternates` lists its address in every language, then `x-default`.
- `localePath(page.path, code)` accepts a path that already has a prefix and moves it to the other language, keeping the query string.
- Mark each switcher link with `hreflang` and `lang`, so screen readers pronounce the language names correctly.

### Typed keys

Register the default catalog once, and `whippet check` and the editor report a key that does not exist:

::Snippet(file="examples/site/app/i18n.ts")

Without this file, any string is accepted. Other catalogs are not compared with the default one: a missing message falls back at runtime.

### Choosing the language

With `detect: true`, only `/` is ever redirected, never a deeper page, because a link to `/de/about` already names its language:

1. A visitor who switched languages on the site before is sent to that language. The choice is kept in the `whippet_locale` cookie, which is set when a visitor follows a link from a page in one language to a page in another, such as the switcher. Arriving at `/de/about` from a search engine sets nothing.
2. Otherwise the browser's `Accept-Language` decides, matching `de-AT` to `de` when the site has no Austrian German.
3. Otherwise, and for the default language, `/` is served as it is.

The redirect is a `302` with `Vary: Accept-Language, Cookie`, so caches keep one answer per language. Search engine crawlers and link-preview fetchers are never redirected: they see every language at its own address.

### Search engines

With `site.url` set, `@whippetHead` writes each version's canonical link and an alternate link per language:

::Snippet(file="framework/i18n-head.txt")

`/sitemap.xml` lists every page in every language with the same alternates. A pattern in `sitemap.exclude` such as `"/login"` leaves out the page in every language; `"/de/*"` leaves out only the German pages.

::Snippet(file="framework/i18n-sitemap.txt")

`whippet build --prerender` writes every page in every language, `about/index.html` and `de/about/index.html`. Under the `prefix` strategy `/` is a redirect, so a static host needs its own redirect from `/` to the default language.

### Outside templates

Middleware, `@route` loads and server routes can call `t()` and `locale()` too. This middleware names each answer's language:

::Snippet(file="examples/site/app/middleware/language.ts")

- Server routes, live component actions and `render()` in your own Elysia routes are not under a language prefix; they use the language of the page that sent the request, else the remembered choice, else the default.
- `redirect()` keeps the path it is given. To stay in the visitor's language, redirect to `localePath("/login")`.
- Called outside a request of an app with `i18n`, for example in a test that renders a component by hand, `t()` throws and says so.

## Options

`i18n` in `whippet.config.ts`:

- `locales` are language tags such as `en`, `de` or `pt-BR`. Each one is also its URL prefix.
- `defaultLocale` is the language of unprefixed URLs, and the language a missing message falls back to.
- `strategy` is `"prefix_except_default"` (the default: `/about` and `/de/about`) or `"prefix"` (`/en/about` and `/de/about`, and `/` redirects).
- `messages` is the catalog folder, `./app/locales` by default. `whippet build` bundles the catalogs of `app/locales`.
- `detect` sends visitors of `/` to their language; see [choosing the language](#choosing-the-language). Off by default.

## Security

- `t()` returns text, and the template escapes it like any other value, so neither a message nor a parameter can inject markup.
- The `whippet_locale` cookie only records a choice the visitor made by following a link; arriving from a search engine sets nothing.

## Limits

- Other catalogs are not compared with the default one: a missing message falls back at runtime.
- A page folder named like a locale, such as `pages/de/`, stops the server.
- Under the `prefix` strategy `/` is a redirect, so a static host needs its own redirect from `/` to the default language.
- Called outside a request of an app with `i18n`, `t()` throws.
