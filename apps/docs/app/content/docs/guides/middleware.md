---
title: Middleware
description: "app/middleware and _middleware.ts: redirects, early answers, headers, and the order they run in."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Middleware is a function that runs before a page or a server route. It can answer the request itself, send the visitor somewhere else, or add headers to the answer. Each file default-exports one function, typed with `defineMiddleware` from `whippet-lang/app`. This one, in `examples/site`, sets a header on every answer:

::Snippet(file="examples/site/app/middleware/language.ts")

## How it works

### Two kinds of files

- `app/middleware/*.ts` runs before **every** page and server route of the project.
- `_middleware.ts` in a folder of `app/pages` or `app/api` runs before every route in that folder and below it.

This one guards a folder of server routes:

::Snippet(file="examples/site/app/api/me/_middleware.ts")

### What a middleware can do

- **Answer:** return a `Response`. Nothing after it runs: no other middleware, no `@route`, no handler.
- **Redirect or 404:** call `redirect("/login")` or `notFound()`, which throw. A page gets the nearest `404.whip`, a server route a JSON `404`.
- **Add headers:** set them on `headers`. They are copied onto the answer unless the page or handler sets the same header itself. `Set-Cookie` values are added, not replaced.
- **Let the request through:** return nothing.

::Snippet(file="framework/app/middleware/headers.ts")

::Snippet(file="framework/app/api/admin/_middleware.ts")

### Order

1. The files in `app/middleware`, sorted by name. Prefix them with numbers, such as `01-auth.ts` and `02-headers.ts`, when the order matters.
2. Each `_middleware.ts` from the outermost folder to the innermost.
3. Then the route. For a page, every `@route`, layouts first, then the render. For a server route, the method check, validation and the handler.

### Middleware or a layout?

A layout's `@route` can protect a folder of pages too (see [Layouts](/guides/layouts)). Use a layout when the check produces data the pages show, such as the signed-in user. Use middleware when the answer is not a page: a JSON `401`, a header, or a check that server routes need as well.

## Options

A middleware receives one object:

| Field | What it is |
| --- | --- |
| `request`, `url` | The request and its parsed URL |
| `route` | `kind` is `"page"` or `"api"`, and `path` is the route's pattern, such as `/users/:id` |
| `params` | The route's parameters, as strings |
| `ctx`, `session` | The request's context and session |
| `headers` | Headers to add to the answer |
| `redirect`, `notFound` | The two throwing helpers |

The `middleware` config key names the folder of global middleware, `app/middleware` by default.

## Security

Middleware runs before validation, so a guard answers `401` or `403` before a visitor can learn which ids or methods exist.

## Limits

::Callout(title="What middleware does not run for")
  404 pages for unknown URLs, error pages, and routes the app adds itself in `app/server.ts` or in an existing Elysia app. Those are Elysia routes; use Elysia's hooks for them. Middleware cannot add fields to `ctx` either: build them in the `context` option, which runs once per request.
