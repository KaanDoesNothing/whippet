# 0480: The body limit of server routes, with and without `Content-Length`

**Status:** accepted, 2026-12-30. Closes item 1 of [0459](0459-gaps-after-forms-and-data.md).

## Problem

Elysia parses a route's body before the handler runs. The form-post guard ([0453](0453-form-post-limits.md)) checks
`Content-Length` only, so a chunked post reached Bun's `maxRequestBodySize` (128 MB) and JSON bodies had no limit.

## Options looked at

- **Bun's `maxRequestBodySize`.** One number per server, not per route; it does not apply to `app.handle()`, and an
  app that calls `app.listen()` itself sets it, not the plugin.
- **A global `onRequest` hook that replaces the request.** Runs for every request, also for routes that read their
  bodies themselves with larger limits (the upload endpoint).
- **A global `onParse` hook that parses everything itself.** Would copy Elysia's parsers (its multipart-to-object
  conversion is not exported).
- **A `parse` and a `transform` hook on each server route** (chosen).

## Decision

Every method of an `app/api` route gets two route hooks (`src/router/body-limit.ts`):

- `parse` computes the limit: `defineRoute({ maxBody })`, else `uploads.maxRequestSize` for form posts, else
  `http.maxBody` (default `"1mb"`, read with the shared size parser). A declared length over it gives the body
  `TOO_LARGE` without reading a byte. Within it, Bun's HTTP framing holds the body to that length and Elysia parses
  as before. A request without `Content-Length` is read here up to the limit; the bytes go to Elysia's parser in a
  copy of the request (Elysia's parsers read `c.request`), and returning `undefined` lets that parser run.
- `transform` puts the original request back, so the handler, `ctx` and `server.requestIP(request)` (used by
  `rateLimit` in `whippet-lang/auth`) see the request the server received.
- The route answers `TOO_LARGE` with `413` and `{ "status": 413, "error": "The request body is too large." }`.

With a parse hook, Elysia's fallback parser reads `text/plain` but no other `text/*`; the hook returns those as
strings, as before. Requests built in-process (`app.handle(new Request(...))`) have no `Content-Length` for a stream
body and take the reading path, so they keep working.

The hooks rely on Elysia 1.4 parsing `c.request` after route parse hooks that return `undefined`; the tests catch a
change. Route rules (`routeRules`) do not take `maxBody`: the setting lives with the route, which knows its body.
Routes an app adds to Elysia itself are bounded only by Bun's `maxRequestBodySize`, which the docs say.

## Tests

`packages/whippet/test/router/body-limit.test.ts`: JSON with and without length, a declared length refused before
reading, an endless chunked body stopped at the limit, text types, form posts under `uploads.maxRequestSize`,
`defineRoute({ maxBody })`, and the original request in the handler.
