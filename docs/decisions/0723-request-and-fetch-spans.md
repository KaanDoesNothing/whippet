# 0723: Request spans, request ids and outgoing fetch

**Status:** accepted, 2026-12-31. Part of [0720](0720-telemetry-without-an-sdk.md).

## Request spans

- One `onRequest` hook, registered **after** every hook that answers before routing (headers, route rules, health,
  the metrics endpoint, cross-site refusals, form guard, static files, scripts, assets, maintenance, overload gate),
  starts a server span and records the start time; an `onAfterResponse` hook ends it. Requests answered earlier
  are not traced: Elysia does not report the end of a response given by `onRequest` (measured; also why the
  overload gate frees its places itself, 0708), so their spans could never end.
- The span is named `METHOD /route/:pattern` from Elysia's matched route once the response is known, and just
  `METHOD` when no route matched, per the HTTP conventions. Attributes: `http.request.method` (unknown methods as
  `_OTHER`), `url.path`, `url.scheme`, `url.query` (redacted), `server.address`, `user_agent.original`,
  `http.route`, `http.response.status_code`, `whippet.request_id`; `error.type` and error status for 5xx only.
- The status comes from the response Elysia reports; an answer from the plugin's `onError` hook is not reported
  there, so the hook notes its status (`noteStatus`); a `NOT_FOUND` code without one is 404.

## Making the span current

The hooks after the request hook cannot be wrapped, so the hook makes the span current with
`AsyncLocalStorage.enterWith`, which Bun carries into every later hook and the handler of that request (measured:
20 concurrent requests on one server each saw their own span). When telemetry is on, the hook always calls
`enterWith`, also with `undefined` for an untraced request, so nothing is left from an earlier request on the same
flow.

`enterWith` inside a nested `app.handle` (the in-process dispatch of a `fetch` line) changes the caller's current
span too, and Bun 1.5.0's `AsyncLocalStorage.run` does not undo an `enterWith` made inside it (measured). So
`isolated(fn)` saves the store and puts it back with `enterWith` after `fn` returns; the caller's `await` then
resumes with its own span.

## Request id and trace id

The request id stays Whippet's own random UUID (0584): it is never taken from a header. A trace that starts at
Whippet uses the request id's 32 hex digits as its trace id, so the id on an error page is the trace to look up. A
request with a valid `traceparent` continues that trace; its span carries `whippet.request_id`, which links the two.
`ctx.log` records get `traceId` and `spanId` fields next to `requestId`.

## Outgoing requests

While telemetry runs, `globalThis.fetch` is replaced by a wrapper (and put back when it stops), so app code,
libraries and cross-origin `fetch` lines are traced alike. Each request gets a client span named by its method
with `http.request.method`, `url.full` (user and password replaced, secret query values redacted), `server.address`,
`server.port`, `http.response.status_code` and, from 400 up or on a network error, `error.type` and error status.
`traceparent` (and `tracestate`) are added unless the caller set `traceparent`. Bun's `fetch.preconnect` is kept.

Context is sent to every origin, as OpenTelemetry's instrumentations do by default: the ids are random and carry
nothing about the user. Same-origin `fetch` lines, answered in process (0503), get the same client span around the
dispatch, and the inner request's server span becomes its child through the injected header.

Without the `telemetry` option, `fetch` is never replaced.
