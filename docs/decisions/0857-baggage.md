# 0857: W3C baggage with the `@opentelemetry/api` bridge

**Status:** accepted, 2027-01-01. Part of item 3 of [0024](0024-loop-wave-six.md); closes gap 2 of
[0832](0832-opentelemetry-api-bridge-tests-and-gaps.md).

## Decision

While the bridge is registered (`telemetry.otelApi: true`), baggage propagates as the
[W3C Baggage](https://www.w3.org/TR/baggage/) specification says, through the API's context:

- **Incoming.** Each request's `baggage` header is parsed into the API's context for that request's flow, so
  `propagation.getActiveBaggage()` returns it in hooks, loads, actions and server routes. A request without the
  header starts with none, so a reused flow never keeps an earlier request's baggage.
- **Outgoing.** The traced `fetch` (0723), and so `fetch` lines both to other origins and in-process, sets `baggage`
  from the active context unless the caller set the header. It is written with or without a span: baggage belongs to
  the caller, not to the trace. An in-process dispatch keeps the baggage its request reads to itself, as `isolated`
  does for the span (Bun's `run` does not undo an `enterWith` made inside it).
- **Propagator.** The bridge's propagator is now the W3C trace context and baggage propagators in one, as the SDK's
  default composite: `inject` writes `baggage`, `extract` reads it (also without a valid `traceparent`), and
  `fields()` lists it. A context with tracing suppressed gets nothing written.
- **Limits.** At most 64 list-members and 8192 bytes, the specification's limits, on the way in and out. Past them,
  whole members are dropped, never cut. Invalid members (a key that is not a token, a value with characters outside
  `baggage-octet`, bad percent-encoding) are skipped; a key given twice keeps its last value. Values are
  percent-decoded on the way in and encoded on the way out; properties after `;` are kept as written, as the API's
  entry metadata.

Baggage lives only in the API's context. Without the bridge, Whippet neither reads nor writes the header: an app
without `@opentelemetry/api` has no API to read baggage with, and a Whippet-only baggage API was not asked for.

## Never copied into span attributes

Neither the bridge nor Whippet's tracer adds baggage entries to spans, logs or metrics. Baggage comes from whoever
called the app, is sent on to every downstream service, and commonly carries user or tenant ids, which Whippet
keeps out of telemetry by default (0723: never headers or bodies). Copying entries into attributes would export
caller-controlled, possibly personal data to the tracing backend without the app choosing to. An app that wants an
entry on a span reads it with `propagation.getActiveBaggage()` and sets the attribute itself, as the SDK's
`BaggageSpanProcessor` is also an explicit opt-in.
