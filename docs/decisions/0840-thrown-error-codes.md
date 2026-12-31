# 0840: Thrown values with a `code` of their own are server errors

**Status:** accepted, 2026-12-31. Closes the "Elysia and `DOMException`" gap of
[0826](0826-request-cancellation-tests-and-gaps.md). Keeps [0213](0213-error-pages.md)'s rules
(error page for pages, JSON under `/api`, generic message and id in production) and
[0825](0825-request-cancellation.md)'s silent `499`. No new syntax, no new dependency.

## The problem

Elysia 1.4.34 derives the `code` its error hooks see from the thrown value itself. In the compiled handler
(`dist/compose.mjs`):

```js
c.code = error.code ?? error[ERROR_CODE] ?? "UNKNOWN"; // TypeBoxError: "VALIDATION" first
```

and the same in the request-level error handler (`if(!context.code)context.code=error.code??error[ERROR_CODE]`) and
`dynamic-handle`. Its own errors set `code` to a string (`NotFoundError` "NOT_FOUND", `ParseError` "PARSE",
`ValidationError` "VALIDATION", `InvalidCookieSignature`, `InvalidFileType`, `InternalServerError`
"INTERNAL_SERVER_ERROR"); a thrown `status(418)` (`ElysiaCustomStatusResponse`) has its numeric status as `code`.

Whippet's `onError` treated only `"UNKNOWN"` and `"INTERNAL_SERVER_ERROR"` as server faults, so any thrown value
with a `code` of its own slipped past it. The codes, measured on Bun 1.5.0 (the `DOMException`, `SQLiteError` and last rows
also through the plugin, in the tests below):

| Thrown by app code                                          | `code` Elysia reports        |
| ----------------------------------------------------------- | ---------------------------- |
| `DOMException` `TimeoutError` (`AbortSignal.timeout()`)     | `23`                         |
| `DOMException` `AbortError` (the app's own, client present) | `20`                         |
| `DOMException` `SyntaxError`, `NotFoundError`, `"Error"`... | `12`, `8`, `0`...            |
| `node:net`, `Bun.connect` refused                           | `"ECONNREFUSED"`             |
| `fetch` refused (a `TypeError`)                             | `"ECONNREFUSED"`             |
| `PostgresError` from `Bun.SQL`                              | `"ERR_POSTGRES_..."`         |
| `SQLiteError` from `bun:sqlite`                             | `"SQLITE_ERROR"` and similar |
| any `Object.assign(new Error(), { code })`                  | that code                    |

For each, nothing was logged and Elysia answered its default `500`, whose body is the error's own **message**,
in production too (`no such table: missing`, `The operation timed out.`): a page got no error page and no id, a
server route got no JSON, and the detail the generic message exists to hide went to the visitor.

## Decision

The plugin decides by Elysia's own codes only (`src/router/error-code.ts`, `errorCode(error, code)`):

- a thrown `ElysiaCustomStatusResponse` keeps its status: the app asked for it, Elysia answers it, nothing is logged;
- a code that is one of Elysia's own strings (`NOT_FOUND`, `VALIDATION`, `PARSE`, `INVALID_COOKIE_SIGNATURE`,
  `INVALID_FILE_TYPE`, `INTERNAL_SERVER_ERROR`, `UNKNOWN`) is kept;
- any other code is the thrown value's own and becomes `"UNKNOWN"`: a server error.

`onError` and `apiError` (server routes and blueprints) both go through it, so an unexpected exception of any shape
takes Whippet's path: logged through `onError` with the request id, the nearest `error.whip` or the built-in page with
the generic message and id in production, the JSON `{ status, error, id }` under `/api`. The client-gone check runs
before it, so an abort after the visitor left is still the silent `499`.

### Rejected

- **Deciding by error class** (`instanceof NotFoundError`, ...). Exact, but Elysia gives `"VALIDATION"` to a
  `TypeBoxError` too, and a second copy of Elysia in an app would turn every real 404 into a logged 500. The string
  codes are what Elysia promises in its `onError` types.
- **Trusting a code only when it differs from `error.code`.** Same result for every shape above, harder to read.

## Tests

- `packages/whippet/test/router/thrown-codes.test.ts`, through `app.handle` against a page, server routes and the
  app's own Elysia routes: a load rejecting with `new DOMException(..., "TimeoutError")` gets `error.whip` with the
  generic message and the id of the log record (production) or its own message (development); an app's own
  `DOMException` `AbortError` with the client present is a logged 500, and with the client gone the silent 499;
  server routes throwing a `DOMException`, an `Error` with `code: "ECONNREFUSED"`, one with a numeric code and a real
  `SQLiteError` answer the generic JSON with the logged id; the app's own Elysia routes throwing a `DOMException` or a
  `SQLiteError` get the built-in page with the id and no detail; a thrown `status(418)`, a validation error (422), a
  body that does not parse (400), a missing page (404 page) and a missing server route (JSON 404) are unchanged and
  log nothing. Ten of its fifteen tests fail without the change.
- `test/live/endpoint.test.ts`: an action throwing a `DOMException` answers the generic JSON with the logged id
  (this passed before: the action endpoint catches its own errors); a `live.rateLimit` hook throwing one is logged
  with an id and its message is kept from the visitor (failed before).

## Gaps

- An app error whose own `code` happens to be one of Elysia's strings (`"NOT_FOUND"`, `"PARSE"`...) is still read as
  Elysia's. No library known to us uses those codes.
- An error that escapes the action endpoint (a throwing `live.rateLimit` or `identity`) gets the HTML error page,
  not the action endpoint's JSON; the browser runtime treats both as a failed action. Unchanged here.
- A thrown `status(...)` is recognised with `instanceof`, so an app with a second copy of Elysia would have its
  thrown statuses logged as server errors. One copy is what the peer dependency gives.
