# 0722: OTLP/HTTP JSON exporter

**Status:** accepted, 2026-12-31. Part of [0720](0720-telemetry-without-an-sdk.md).

Checked against the OTLP specification (https://opentelemetry.io/docs/specs/otlp/) as published.

## Encoding

JSON only (`Content-Type: application/json`), as the OTLP/HTTP JSON mapping says: lowerCamelCase field names, trace
and span ids as hex strings, enums (span kind, status code, aggregation temporality) as numbers, 64-bit integers
(times, counts, integer attributes and points) as decimal strings. Times are kept to the microsecond
(`performance.timeOrigin + performance.now()`). Paths: `/v1/traces` and `/v1/metrics` under the endpoint, default
`http://localhost:4318`; the per-signal endpoint variables are used as they are.

**Protobuf is not implemented.** It would need a protobuf encoder (a dependency or several hundred lines) for no
gain the collectors need: every OTLP/HTTP receiver accepts JSON on the same port. An `OTEL_EXPORTER_OTLP_PROTOCOL`
other than `http/json` is warned about at startup rather than refused, since platforms often set it globally.

## Delivery

- **Batching:** up to 512 spans per request, sent when 512 are waiting or every five seconds; one request in flight
  at a time.
- **Bounded memory:** at most 2048 spans wait; more are dropped and counted (`dropped()`).
- **Retries:** 408, 429, 502, 503 and 504 and network errors are retried up to five times, waiting for
  `Retry-After` (seconds or an HTTP date, at most 30 s) or exponential backoff from 1 s with jitter (half to the
  full step, at most 30 s). Other statuses drop the batch. A `200` with `partialSuccess` is logged and never
  retried, as the spec requires.
- **Timeout:** 10 s per request (`OTEL_EXPORTER_OTLP_TIMEOUT`).
- **Warnings** about the collector go through the logger at most once a minute, so an absent collector in
  development does not flood the console.
- Exports use the `fetch` captured before the outgoing-request instrumentation (0723) wraps it, so exports are not
  traced themselves.
- Stopping the plugin (`onStop`) sends what is waiting and a last metrics export.

## Console exporter

`exporter: "console"` writes one `info` record per span (`span <name>` with ids, duration, status and attributes)
through the `logging` channels, so it is redacted and formatted like every other record.

**Update (0760):** OTLP/HTTP protobuf and gzip are implemented, behind `telemetry.protocol` and
`telemetry.compression` and the standard variables; JSON stays the default. See [0760](0760-otlp-protobuf.md).
