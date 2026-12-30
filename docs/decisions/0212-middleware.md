# 0212: Middleware

**Status:** accepted, 2026-12-30. Implements the middleware half of item 1 of
[after milestone 9](../plans/after-milestone-9.md).

## Decision

Two kinds of files, each default-exporting a function typed by `defineMiddleware` from `whippet-lang/app`:

- **`app/middleware/*.ts`** (plugin option `middleware`, mounted by `createApp` when the directory exists) runs before
  **every** page and server route. Only the directory itself is read, not subdirectories.
- **`_middleware.ts`** in a directory of `app/pages` or `app/api` runs before every route **in that directory and
  below**. It is not a route (the `_` prefix already says so).

```ts
import { defineMiddleware } from "whippet-lang/app";

export default defineMiddleware(({ session, headers, redirect }) => {
  if (session.data === null) redirect("/login");
  headers.set("cache-control", "no-store");
});
```

A middleware receives `request`, `url`, `route` (`{ kind: "page" | "api", path }`, the Elysia pattern),
`params` (raw strings), `ctx`, `session`, `headers`, and the throwing `redirect()` and `notFound()`. It may:

- **return a `Response`**, which answers the request; nothing after it runs;
- **throw** `redirect()` or `notFound()` (the nearest `404.whip` for a page, a JSON 404 for a server route);
- **add headers**: `headers` is one `Headers` object per request, shared with the server route's handler, and its
  values are copied onto the final response where the response has no header of the same name, so a route's own
  header wins. `Set-Cookie` is appended. Headers also apply to a `Response` a middleware returns.
- return nothing, which lets the next one run.

## Ordering rules

1. Global middleware, sorted by file name (`01-auth.ts` before `02-headers.ts`).
2. `_middleware.ts` files from the outermost directory to the innermost.
3. Then the route: for a page, every `@route` (layouts first, 0112) and the render; for a server route, the
   method check (405), validation (0211), and the handler.

Middleware runs **before** validation and the method check, so an auth middleware answers `401` before a client
can probe which ids or methods exist. All the files of one request are imported before the first one runs, so a
broken file fails every request it guards rather than half of them.

## What middleware does not cover

- **404 and error pages.** A middleware guards a route; a 404 for an unknown URL or a 500 has none. Headers every
  response needs belong in the plugin's security headers or an Elysia hook in `app/server.ts`.
- **Routes an app adds itself** in `app/server.ts` or a drop-in app. Those are Elysia routes, with Elysia's hooks
  (`beforeHandle`, `onBeforeHandle`).
- **Passing data to the route.** A middleware cannot add fields to `ctx`; the `context` option builds `ctx` once
  per request, and a second channel would make the context's type depend on which middleware ran. A `@route` load
  or a handler reads what it needs from `ctx` and `session` itself.

## Not chosen

- **Named middleware that pages opt into** (Nuxt's `definePageMeta({ middleware })`): it needs page-level
  metadata syntax; directory middleware covers the common case ("everything under `/admin`") with a file.
- **Elysia's `onBeforeHandle`:** it would also run for an app's own routes and for the 404 handling, and its order
  relative to `resolve` and other plugins is Elysia's, not something a project can read from its files.
