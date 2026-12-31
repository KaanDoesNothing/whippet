---
title: "@route: page data"
description: "params and query schemas, load lines, ctx, redirect and notFound in pages, and what the compiler generates."
imports:
  Compiled: ../../../components/Compiled.whip
  Sample: ../../../components/Sample.whip
---

::Sample(name="framework/app/pages/blog/[slug]")

`@route` says what a page needs from the request, and loads its data before it renders. It is allowed only in files under a `pages` folder: pages and their layouts.

## Syntax

`@route` comes after `@props` and before `@server`. It holds, in this order:

- `params: schema`, at most once. The schema is written with `t` and checks the path's parameters, converted first: `"42"` becomes `42` for `t.Integer()`.
- `query: schema`, at most once, for the query string.
- `load name = expression` lines. They run in order, each is awaited, and each sees the ones above it.

In a route, `ctx`, `t`, `params`, `query`, `redirect(url)`, `notFound()` and `defer(value)` are available. `redirect` and `notFound` throw, so `find(...) ?? notFound()` never leaves `undefined` in the load. `defer` starts a slow load without waiting for it; the template shows it with `@await`, and the page [streams](/guides/streaming). A load may not take the name of one of these.

## Behaviour

- Params that fail their schema answer 404: the address names no page. A query that fails its schema answers 400.
- Every load is typed: the template above knows that `entry.data.date` is a `Date`.
- `load title` and `load description` are special: layouts read them from the page prop, and `@whippetHead` writes them into the head. See [head and SEO](/guides/head-and-seo).
- A load that is a component, like `Body` above, can be rendered by name.

## Compiled result

The route becomes a `route` definition next to the component: the schemas, and a `load` function that runs the lines in order and returns them for the template.

::Compiled(name="framework/app/pages/blog/[slug]")

## Edge cases

- A page with `@route` cannot have `@server` ([WHIP3014](/errors/whip3014)). Render a live component from the page instead.
- Pages are rendered without props. A route can still read the session through `ctx.session`.
- Two `params:` lines, or a malformed load, are [WHIP2008](/errors/whip2008).

## Errors

| Code | When |
| --- | --- |
| [WHIP2008](/errors/whip2008) | A repeated schema or a malformed `load` line |
| [WHIP3005](/errors/whip3005) | `@route` in a file outside a `pages` folder |
| [WHIP3014](/errors/whip3014) | `@server` in a page with `@route` |

See [pages and routing](/guides/routing) for file names, URLs and 404 pages.
