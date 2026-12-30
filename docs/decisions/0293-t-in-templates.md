# 0293: `t()` in templates: an import that reads the request's locale

**Status:** accepted, 2026-12-30. Part of [0290](0290-i18n-config.md).

## The problem

Templates need `t(key, params)` without new syntax. The locale belongs to the request, not to the component.

## Options

1. **`ctx.i18n.t`**, a property of the resolved context next to `ctx.session`. Every component has `ctx`, but `ctx`
   is the application's type (`Context`, 0030); a reserved field changes every app's type, and `ctx.i18n.t("...")`
   is noisy in markup.
2. **A prop** passed down from the layouts. Every component in between would have to forward it.
3. **An import from `whippet-lang/i18n`** whose functions read the locale from an `AsyncLocalStorage` that the plugin
   fills around each request, as `@whippetHead` finds its page (0152).

## Decision

Option 3: `@import { t } from "whippet-lang/i18n"`, then `h1 {t("home.title")}`. The module exports:

- `t(key, params?)`: the message in the current locale (0292);
- `translate`: the same function. In a `@route` load `t` is Elysia's schema builder (0110), so a page that sets
  `load title = ...` from a message imports `translate` for its loads. Renaming the schema builder would break every
  existing `@route`; a second name for one function is the smaller cost;
- `locale()`: the current locale, for `Intl` formatters;
- `locales()`: the site's locales, for a switcher;
- `localePath(path, locale?)`: `path` in a locale (by default the current one). It accepts a path that already has a
  prefix, so a switcher passes `page.path`, and it keeps the query and fragment;
- the types `Register`, `MessageKey`, `MessageParams`, `I18nOptions`, `I18nStrategy` and `PageAlternate`.

The plugin runs these with the locale current: a page's middleware, `@route` loads and render; 404 and error pages;
server routes, live actions and `render()` in hand-written routes (in the locale of their `Referer`, 0291). Called
anywhere else (a component rendered by hand in a test, an app without `i18n`), the functions throw an error that says
so rather than guess a locale.

The store holds the app's own checked config, so two apps in one process (the site and the drop-in example) never
share a locale.
