# 0859: API metrics, baggage and logs: tests and gaps

**Status:** accepted, 2027-01-01. Closes [0855](0855-opentelemetry-api-metrics.md),
[0856](0856-opentelemetry-api-metrics-export.md), [0857](0857-baggage.md) and [0858](0858-opentelemetry-api-logs.md).

## Tests

All run against the real `@opentelemetry/api` 1.10.0.

- `test/telemetry/otel-metrics.test.ts`: the meter provider is assigned to the package's `MeterProvider` (a
  compile-time check); counter, up-down counter, histogram (advice sorted and cleaned, negative values dropped) and
  synchronous gauge values under the library's scope; integer truncation and non-finite values; the SDK's buckets
  without advice; the same instrument for the same name and kind (any case), a warning and a no-op for another kind;
  the empty meter name; instruments that outlive `resetMetrics`. Observable gauge, counter and up-down counter read at
  every collection, the last observation winning, a failing callback losing only its own, `removeCallback`; a batch
  callback run once per collection for two observables, ignoring one it was not given, and removed in parts. OTLP/JSON
  and protobuf with three scopes, Whippet's first; Prometheus text with scope labels, escaped label values and help,
  `_total`, `_milliseconds` buckets and `_ratio`; the unit table. A meter provider registered first (what an SDK does)
  gets a warning and is left in place; after unregistering, kept instruments and callbacks record nothing.
- `test/telemetry/otel-baggage.test.ts`: parsing (decoding, properties, invalid members, last key wins, `__proto__`),
  the 64-member and 8192-byte limits both ways, formatting; `inject` and `extract` through the API (with and without
  `traceparent`, several header lines, suppressed tracing, `fields()`); a request's baggage as the active baggage and
  cleared by the next request; `traceOutgoing` adding `baggage` with none of it in the client span's attributes, a
  caller's header kept; an in-process dispatch not changing the caller's baggage; nothing read or written without the
  bridge.
- `test/telemetry/otel-logs.test.ts`: the logger provider is assigned to the package's `LoggerProvider`; a record with
  scope, severity, text, body, event name, time and the trace of the active API span; redaction of attributes and
  body; `enabled()` and the level; an unspecified severity; no sink; `exception`; bytes; one `scopeLogs` entry per
  scope in JSON and the `eventName` field in protobuf; through `startTelemetry` with logs on, a record emitted through
  the API reaches `/v1/logs`, and loggers are disabled once it stops.
- `test/telemetry/otel-plugin.test.ts`: through the plugin, a server route records a counter with a meter taken at
  request time, reads the request's baggage, and its `fetch` sends the baggage on to a fake service; the counter is in
  the Prometheus text with its scope labels, and no exported span contains the baggage. The child-process test now
  checks that the meter provider is registered with the option on, and that nothing is imported or registered with it
  off. The registration tests of `otel-api.test.ts` cover all five globals.

Line coverage: `baggage.ts`, `otel-metrics.ts`, `otel-logs.ts`, `otel-register.ts`, `metrics.ts`, `prometheus.ts`,
`logs.ts`, `outgoing.ts`, `otlp-proto.ts`, `otel-bridge.ts` and `runtime.ts` 100%; `otlp.ts` and `http.ts` keep
their older uncovered lines. The
telemetry (225 tests), server, log, jobs, fetch, integration, router, DevTools, realtime and externals
suites pass. `bun bench/run.ts --check` passes. `bun run typecheck` (root project), ESLint and Prettier on the
changed files, the docs library tests and `bun run docs:build` pass. `bun run check`, `docs:a11y` and the end-to-end
tests were not run (memory limits of the shared machine).

## Gaps

1. The API has no proxy meter provider: a meter taken with `metrics.getMeter` before the bridge registers (at module
   load, before the plugin starts; the import is asynchronous, 0830) is the API's no-op for good. The guide says to
   take meters when the work runs. Instrumentations that take their meter in a constructor and are set up before the
   plugin starts record nothing.
2. Observable callbacks have no time limit; a callback that never settles holds up the export and the scrape, as a
   Whippet `gauge` callback does.
3. An observable callback past 2000 attribute sets loses the rest instead of counting them under
   `otel.metric.overflow`.
4. Exemplars (the context argument of `add` and `record`), views, delta temporality and exponential histograms are
   not supported; metrics are cumulative with explicit buckets.
5. Prometheus: two label names that escape to the same name (`a.b` and `a_b`) are not joined with `;` as the
   compatibility specification asks, and two metrics of one Prometheus name but different types share the first
   one's `# TYPE`.
6. All or nothing: an app whose SDK registered one signal gets none bridged (0855), and
   `@opentelemetry/api-logs`'s separate global is not bridged (0858). Scope attributes and schema URLs are dropped.
7. Baggage is only reachable through the API; Whippet has no baggage helper of its own. A `fetch` made through a
   client other than the global `fetch` (which Whippet wraps while telemetry runs) sends baggage only when that
   client calls `propagation.inject` itself.
