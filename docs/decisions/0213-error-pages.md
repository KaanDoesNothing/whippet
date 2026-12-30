# 0213: `error.whip` and JSON errors

**Status:** accepted, 2026-12-30. Implements item 2 of [after milestone 9](../plans/after-milestone-9.md). Extends
[0112](0112-layouts-and-not-found.md) (404 handling).

## Decision

`error.whip` (or `error.md`) in a pages directory is the page for server errors below it, found like `404.whip`:
the one in the deepest directory whose static names match the URL. It is no longer a route: a project with a page
at `/error` must rename it. It renders with its layouts and its own `@route`, and receives three props:

```pug
@props
  status: number
  message: string
  id: string
```

- `status` is `500`. It is a prop so the page does not hard-code it, and so later statuses can reuse the page.
- `message` is a generic sentence in production. In development it is the error's `Name: message`; the stack goes
  to the terminal through `log`, not into HTML.
- `id` is a fresh UUID passed to the `log` option with the error, in production **and** development when
  `error.whip` answers, so a visitor can report it and an operator can find it.

When it applies: errors Elysia classifies as the server's fault (`UNKNOWN`, `INTERNAL_SERVER_ERROR`), for any
request outside `/api`, any method. Redirects, `notFound()`, forbidden and invalid-query answers keep theirs.

**Fallbacks.** Without an `error.whip`, production keeps the built-in page with the error id (0030) and
development keeps Elysia's own answer, so nothing changes for existing apps. When `error.whip` itself throws, or
the request's context cannot be built, the built-in page answers in production (Elysia's in development): an error
page can never loop.

Middleware does not run for error pages (0212). The layouts' `page` prop is built as for any page, so a layout
can show `page.title` from the error page's own `@route`.

## Server routes

Under `/api` ([0210](0210-server-routes.md)) a server error is `500 { "status": 500, "error": message, "id": id }`,
with the same production and development rules, and logged the same way. Development gets the message too,
because a JSON client has no overlay to look at.

## Not chosen

- **One page for every status** (`error.whip` also for 404 and 400): `404.whip` already exists with its own
  lookup and is the common case; merging would break existing projects.
- **The stack in development:** it would put file paths into HTML that can end up in screenshots and bug
  reports; the terminal already has it.
