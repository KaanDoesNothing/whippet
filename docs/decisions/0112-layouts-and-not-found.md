# 0112: Layouts, `notFound()` and `404.whip`

**Status:** accepted, 2026-12-30. Part of [0004](0004-full-framework-scope.md).

## Layouts get no props

The brief leaves open whether layouts receive the route or the page's data as props. **Minimal choice: they
receive none.** A page and its layouts are rendered with `{}` as props; a layout's own data comes from its own
`@route` section, which runs with the same request (same `params`, `query` and `ctx`). That covers the common
cases without a new contract:

- a signed-in area: `admin/_layout.whip` with `load user = ctx.session.data ?? redirect("/login")` protects every
  page below it;
- navigation that shows the visitor: `load visitor = ctx.session.data`.

Order per request: every `@route` runs first, outermost layout first and the page last, then the page renders and
each layout wraps the result through `@children`, innermost first. So a layout's redirect happens before the page
loads anything, and nothing is rendered for a request that ends in a redirect or a 404.

**Not covered yet:** a page cannot set the layout's `<title>`. That needs a page-to-layout channel (a `@head`
block, or page metadata); it is left for the milestone that adds `prerender` and Markdown frontmatter, where
titles become data anyway.

## `notFound()`

`whippet-lang` exports `notFound()`, `NotFound` (an `Error` with `status = 404`) and `isNotFound()`, recognised by
a `Symbol.for` brand like `Redirect` (0030). Outside `@route` it returns the error, as `redirect()` does, so route
code writes `throw notFound()`; inside `@route` the built-in throws by itself.

## 404 handling in the plugin

`onError` answers with 404 when a `NotFound` is thrown anywhere (a load, a component, or the app's own route), and,
when `pages` is set, when Elysia finds no route for a `GET` or `HEAD` request. The page is the `404.whip` of the
deepest directory whose static names match the leading segments of the URL path, rendered with its layouts and its
own `@route` (with empty `params`). Without a `404.whip`, or when it throws `notFound()` itself (no loops), a
small built-in page is used. A redirect thrown while rendering it (a signed-in layout) is honoured. Other
methods keep Elysia's own answer, so an API client is not sent HTML.

A request that matched no route never reached `resolve`, so its context is built in `onError`. Elysia leaves
`cookie` undefined there (despite its type), so the jar is parsed with `elysia/cookies`' `parseCookie`.

**Update (milestone 4):** layouts now receive one prop, `page` (title, path, and a Markdown page's frontmatter and
headings), which closes the title gap above; see [0161](0161-markdown-pages-and-page-prop.md).
