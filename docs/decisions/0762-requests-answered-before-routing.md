# 0762: Spans and metrics for requests answered before routing

**Status:** accepted, 2026-12-31. Item 4 of [0020](0020-next-wave.md). Closes gap 3 of
[0729](0729-devtools-waterfall-overhead-and-gaps.md); changes [0723](0723-request-and-fetch-spans.md).

## Problem

The request span starts in an `onRequest` hook placed after every hook that answers before routing, and ends in
`onAfterResponse`, which Elysia does not call for a response returned from `onRequest` (0708, 0723). Files, scripts,
health checks, maintenance pages and overload refusals were invisible to dashboards.

## Decision

- With telemetry on, the plugin's **first** `onRequest` hook notes the arrival time of the request
  (`requestArrived`). Every hook that may answer passes its answer through `answeredEarly(request, response, by)`.
  When it answers, the span and metric are recorded right there, from the arrival to the moment the response is
  ready (a file's body may still be streaming: noted in the guide). Without telemetry `early` is a function that
  returns the response unchanged, so nothing else runs.
- **Span:** a server span named `METHOD <by>` (`GET static`), continuing an incoming `traceparent` and using the
  request id as trace id like routed requests, with the usual request attributes, `http.response.status_code`,
  `whippet.answered_by` and, for 5xx, `error.type` and error status. Health checks get no span: probes every few
  seconds would bury real traces, which is also why OpenTelemetry's HTTP instrumentations usually exclude them.
- **Metric:** `http.server.request.duration` with method, status, `whippet.answered_by` and `error.type` for 5xx.
  `http.route` is left out: the HTTP conventions reserve it for route templates, and `static` is not one, so a
  dashboard grouping by route still shows routed requests only and can split the rest by `whippet.answered_by`.
- **Kinds:** `rule` (route rules: redirects, CORS preflights), `health`, `refused` (cross-site and oversized form
  posts), `static` (public files) or `prerendered` (a public file served as `text/html`, which is how prerendered
  pages are served), `asset` (imported assets, extracted stylesheets, fonts, color mode script, Open Graph images),
  `script` (the runtime and its chunks, client modules, navigation and its chunks, push and helper scripts),
  `maintenance`, `overload`. A fixed list, so the metric's cardinality stays small.
- The Prometheus endpoint itself is still neither traced nor counted (0726).
- A routed request's span and duration now also start at the arrival, so the hooks before routing (static file
  lookups, the maintenance check) count towards it.

## Not chosen

- Wrapping the whole plugin in a `mapResponse` or Bun `fetch` wrapper: Elysia owns the server, and the plugin can be
  mounted into an app the user built.
- Span names with the path (`GET /logo.png`): unbounded cardinality, against the HTTP conventions.
