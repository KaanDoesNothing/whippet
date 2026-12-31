# 0831: How `@opentelemetry/api` maps onto Whippet's tracer

**Status:** accepted, 2026-12-31. Part of [0830](0830-opentelemetry-api-bridge.md). Checked against
`@opentelemetry/api` 1.10.0 (its `dist` sources and type declarations) and the behavior of the JavaScript SDK's
`Span` where the API leaves it open.

## Tracer provider and spans (`otel-bridge.ts`)

- `getTracer(name, version)` returns one tracer per name and version. Its spans carry the name and version as their
  instrumentation scope: `FinishedSpan` gained an optional `scope`, and `encodeSpans` groups spans into one
  `scopeSpans` entry per scope (Whippet's own, `whippet-lang`, first), for JSON and protobuf alike. An empty name
  becomes `unknown`, as the SDK warns and does.
- `startSpan(name, options, context)` starts a Whippet span (`startSpan` of `tracer.ts`), so sampling, limits,
  redaction and the exporter are Whippet's. The parent is the span in the given context, else the active one;
  `root: true` or a context without a span starts a new trace. The API's kinds (0 to 4) are OTLP's minus one.
  `startTime`, `end(time)`, event and exception times accept every `TimeInput`: `[seconds, nanoseconds]`, a `Date`, or
  milliseconds, read as `@opentelemetry/core` reads them (a number below `performance.timeOrigin` counts from it).
- Attributes: `undefined` and `null` values are dropped, `null` entries are dropped from arrays, mixed arrays and
  objects are dropped, and infinities and NaN become strings (OTLP/JSON has no number for them). Strings are cut at
  2048 characters by the tracer as for Whippet's spans.
- Links given at the start and through `addLink` / `addLinks` keep their attributes; `Span` gained `addLink`, and
  `addEvent` an optional time. Links with invalid ids are dropped. Links do not affect sampling of a new trace,
  matching the SDK's default parent-based sampler; Whippet's rule that a job follows its linked span (0721) is kept
  for Whippet's own spans.
- `setStatus` follows the SDK: unset changes nothing, ok is final, a message is kept only with error, and nothing
  changes after `end`. `isRecording()` is false for an unsampled span and after `end`.
- `recordException` adds an `exception` event with `exception.type` (the code, else the name), `exception.message`
  and `exception.stacktrace`, as the semantic conventions name them, with `Bearer`/`Basic` credentials removed
  (`safeText`, as `recordError` does). Like the SDK it does not set the status, and records nothing when there is
  neither a type nor a message.
- `spanContext()` has Whippet's ids, `traceFlags` 1 or 0 from the sampling decision, `isRemote: false`, and the
  `tracestate` as the API's `TraceState` (made with the package's `createTraceState`).
- A context carrying `suppressTracing()` of `@opentelemetry/core` (`Symbol.for("OpenTelemetry SDK Context Key
SUPPRESS_TRACING")`) gets the API's invalid, non-recording span, and `inject` writes nothing for it. When tracing
  is off (`telemetry` stopped while a library still holds a tracer), spans are non-recording too.

## Context manager

Whippet's current span (the `AsyncLocalStorage` of `tracer.ts`) stays the single source of truth. The manager keeps
the API's `Context` (baggage, suppression, other libraries' keys) in a second `AsyncLocalStorage` and reconciles on
every `active()`:

- With no API context in the flow, `active()` is a root context holding the API span of Whippet's current span,
  kept per span so repeated calls return the same object. `trace.getActiveSpan()` therefore sees the request span.
- When the stored context's span is not Whippet's current span (Whippet started a span inside `context.with`, or
  `enterSpan` moved the request on), Whippet's span replaces it and the other keys are kept.
- `with(context, fn)` makes the context's span Whippet's current span for `fn`, so Whippet's spans (`span()`,
  queries, `fetch`) started inside `startActiveSpan` are children of the API span. A span the bridge did not make
  (the one `trace.setSpanContext` wraps around an extracted parent, or another tracer's) gets a stand-in Whippet span
  that records nothing and carries its ids; the API span itself stays what the flow reports as active. An invalid
  span means no current span.
- One API span object per Whippet span (a `WeakMap` each way), so `getActiveSpan()` returns the span
  `startActiveSpan` handed to its callback.
- `bind` wraps functions; other targets (event emitters) are returned unchanged. `attach` (new and optional in 1.10)
  is implemented with `enterWith` on both stores, and its token restores both.

## Propagator

`inject` writes `traceparent` with `formatTraceparent` and the span's `tracestate`; `extract` reads them with
`parseTraceparent` and `parseTracestate` (0721), so the API follows the same rules as Whippet's requests: an invalid
header leaves the context unchanged, and several values of one header are joined by commas as they would arrive, so
two `traceparent` values fail. `fields()` is `traceparent` and `tracestate`. Baggage is not propagated.
