# 0729: DevTools waterfall, overhead, tests and gaps

**Status:** accepted, 2026-12-31. Closes the work of 0720 to 0728.

## DevTools waterfall

Under `whippet dev` (when DevTools tracing is on, 0441) the plugin starts the span pipeline even without a
`telemetry` option, sampling every request and keeping the last 1000 finished spans in memory; nothing is exported
unless `telemetry` is set. The DevTools trace of a page records the OpenTelemetry trace id of its request, the app
process's data endpoint answers the request's spans as `waterfall` rows (depth, start offset, duration, error,
attributes), and the Page tab shows them in a table under "Trace": the name indented by depth, start and duration in
milliseconds, and a decorative bar (hidden from assistive technology, sized through the CSSOM so a strict
`style-src` allows it). Attributes show as the name's tooltip.

## Overhead

`bench/run.ts` gains three entries next to `http GET /blog (identity)`, without changing the recorded baselines
(entries without a baseline are printed, not judged): the same page from an app with `telemetry` whose telemetry is
stopped (`telemetry off`), traced with every trace exported over OTLP/HTTP JSON to a local sink (`traced,
exported`), and traced but not sampled. Telemetry is process-wide, so entries may now have `before`/`after` steps
that turn it on only while they run.

Measured on the development machine (Ryzen 7 5800, Windows 11, Bun 1.5.0, other agents using the CPU, so about
±5–7% per result): telemetry off 5,806 to 6,484 requests/s, traced and exported 5,764 to 6,066, traced and not
sampled 5,879 to 6,284, for the plain page at 6,005 to 6,086 in the same runs. The differences are within the noise
of one run; tracing costs a few percent at most on this page. Base `origin/scaling` measured 6,337 to 6,409
requests/s for the plain page on the same machine in between, also within noise of the branch.

When the option is absent nothing is installed: no request hooks, no `fetch` wrapper, and each instrumented place
checks one module-level flag.

## Tests

`packages/whippet/test/telemetry/`: trace context edge cases (versions, lengths, case, zero ids, flags, joined
headers, tracestate grammar, limits and truncation), spans (nesting, sampling, links, limits, errors without
credentials, isolation of `enterWith`), metrics and the Prometheus format (exact text), OTLP JSON shapes, the exporter
against a fake collector over HTTP (batching, headers, 503 with `Retry-After`, 429 backoff, giving up, 400, partial
success, unreachable collector, bounded queue, timer), the option and every environment variable, the metrics
endpoint (token, loopback, forwarded requests), the relay with in-memory workers and with `supervise` and fake
processes, the SQLite driver's spans and metrics, `fetch` wrapping, request status rules, a full plugin with pages,
middleware, server routes, an outgoing `fetch` to a server that echoes `traceparent`, a `fetch` line answered in
process, errors, 404 and the Prometheus endpoint, and the DevTools waterfall through the data endpoint. Line
coverage of `src/telemetry/` is 98 to 100% per file.

## Gaps

1. OTLP protobuf and gRPC are not implemented (0722).
2. No OpenTelemetry logs signal; log records carry `traceId` and `spanId` as fields instead.
3. Requests answered before routing, and requests refused by the overload gate, have no span or metrics (0723).
4. A request whose `onAfterResponse` never fires (if Elysia skips it, such as a client that disconnects early) leaves
   `http.server.active_requests` one too high; its span is never exported.
5. Live push streams: the stream itself is one long request; each refresh it triggers is its own action request,
   traced as `live refresh`, but the publish that caused it is not linked to it.
6. `@opentelemetry/api` users (third-party libraries) do not join Whippet's traces (0720).
7. Postgres queries were not run against a real server in these tests; the SQLite driver path is tested.
8. The docs site build and its accessibility checks were not run with this change (shared resources); the panel's new
   table was not checked with axe.

**Update (0760 to 0765):** gaps 1 (protobuf; gRPC stays out), 2, 3, 4 and 5 are closed by
[0760](0760-otlp-protobuf.md), [0761](0761-logs-signal.md), [0762](0762-requests-answered-before-routing.md),
[0763](0763-active-requests-without-leaks.md) and [0764](0764-publish-links.md); see
[0765](0765-telemetry-follow-ups-tests-and-gaps.md) for what remains.
