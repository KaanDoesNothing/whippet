# 0721: Trace context and sampling

**Status:** accepted, 2026-12-31. Part of [0720](0720-telemetry-without-an-sdk.md).

Checked against the W3C Trace Context Recommendation (https://www.w3.org/TR/trace-context/) as published.

## `traceparent`

- Version `00` must be exactly 55 characters: `00-<32 hex>-<16 hex>-<2 hex>`, lowercase only. All-zero trace or
  parent ids are invalid.
- Version `ff` is invalid. A higher version is read at the fixed positions of version `00` and accepted when it is
  exactly 55 characters or continues with `-`.
- Only the lowest flag bit (sampled) is read, with a mask; outgoing headers are written as version `00` with
  reserved bits zero.
- Any invalid header restarts the trace and drops `tracestate`. Two `traceparent` headers arrive joined by a comma
  and fail the length check, which restarts the trace too.

## `tracestate`

Read only with a valid `traceparent`. Members are split on commas, optional spaces and tabs trimmed, empty members
skipped. Keys and values are checked against the spec's grammar (simple and `tenant@system` keys, printable values
without `,` or `=`). More than 32 members, a malformed member or a duplicate key drops the whole header (the spec
allows dropping either the header or the entry; the whole header is simpler and safer). A header over 512
characters loses members over 128 characters first, then members from the end.

## Sampling

Parent-based with a ratio for new traces: a span with a parent (local or remote) follows the parent's sampled flag;
a new trace is kept when the low 52 bits of its trace id, as a fraction, are below `sampleRate`, so every process
decides the same for the same trace. A new trace started by a job run follows the sampled flag of the span it links
to (0728). `OTEL_TRACES_SAMPLER` values `always_on`, `always_off`, `traceidratio` and their `parentbased_` forms map to
a rate; all of them follow a parent, which differs from the plain `always_*` samplers only for requests that arrive
with a parent.

An unsampled span still has ids and is propagated (`-00`), so a downstream service sees the decision.

A client can send `traceparent` with the sampled flag to force its own request to be traced. That costs the spans
of that request only; Whippet never takes a request id or identity from the header (0723).
