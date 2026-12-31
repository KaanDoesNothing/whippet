# 0720: OpenTelemetry without an SDK

**Status:** accepted, 2026-12-31. Item 5 of [0019](0019-scaling-and-observability.md).

## Decision

Traces and metrics are an in-house, spec-following implementation in `src/telemetry/`, about 2,800 lines with their
documentation, and **no new dependency**. Neither `@opentelemetry/api` nor the JavaScript SDK is added.

- `context.ts`: W3C Trace Context (0721). `tracer.ts`: spans and the current span. `exporter.ts`, `otlp.ts`: OTLP/HTTP
  JSON (0722). `http.ts`, `outgoing.ts`: requests and `fetch` (0723). `config.ts`, `runtime.ts`: the option (0724).
  `metrics.ts`, `prometheus.ts`, `endpoint.ts`, `relay.ts`: metrics (0725 to 0727). `instrument.ts`: the
  framework's own spans (0728). `waterfall.ts`: the DevTools (0729).
- A new entry point, `whippet-lang/telemetry`, for an app's own spans and metrics: `span`, `traceparent`,
  `activeSpan`, `counter`, `upDownCounter`, `histogram`, `gauge`, `flushTelemetry`, the context helpers and types.
  It is added to the conventions' entry points, and `telemetry` to the config keys.
- Names follow the current OpenTelemetry semantic conventions (HTTP server and client, database client,
  messaging); Whippet-specific ones are under `whippet.`.

## Why not the SDK

The Node SDK brings dozens of packages, `require-in-the-middle` style patching, a context manager built on
`async_hooks` that Bun implements partly, and protobuf encoders; its value (auto-instrumentation of popular Node
libraries) mostly does not apply to a framework that owns its router, renderer, data layer, queue and mailer. What
Whippet needs from it is small and well specified: the `traceparent` format, the OTLP JSON mapping, batching with
retries, and the Prometheus text format.

`@opentelemetry/api` would let third-party libraries that use it join Whippet's traces. Not added now: no
dependency of Whippet uses it, and a library that does would need a registered global tracer provider, which is the
SDK's job. Noted as a gap (0729).
