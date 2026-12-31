# 0760: OTLP/HTTP protobuf and gzip

**Status:** accepted, 2026-12-31. Item 4 of [0020](0020-next-wave.md). Changes [0722](0722-otlp-http-json-exporter.md),
which left protobuf out.

Checked against the OTLP specification 1.12.0 (https://opentelemetry.io/docs/specs/otlp/), the OTLP exporter
configuration (https://opentelemetry.io/docs/specs/otel/protocol/exporter/) and the `.proto` files of
opentelemetry-proto on `main` (trace, metrics, logs, common, resource and the three collector services).

## Decision

- `telemetry.protocol: "http/json" | "http/protobuf"` and `telemetry.compression: "gzip" | "none"`.
  `OTEL_EXPORTER_OTLP_PROTOCOL` and `OTEL_EXPORTER_OTLP_COMPRESSION` win over them, and each has a per-signal form
  (`OTEL_EXPORTER_OTLP_{TRACES,METRICS,LOGS}_{PROTOCOL,COMPRESSION}`), as the exporter configuration says. Bad
  config values stop startup; unknown environment values are warned about and the config's value is used.
- Protobuf bodies are sent with `Content-Type: application/x-protobuf`; gzip adds `Content-Encoding: gzip` (Bun's
  `gzipSync`). The collector answers in the encoding it received, so a `200` is read as protobuf when its content
  type says so, and a populated `partial_success` (field 1 holding the rejected count and the message, the same
  numbers for every signal) is warned about and never retried, as for JSON.
- **A hand-written encoder, no dependency.** `src/telemetry/protobuf.ts` (about 330 lines with its docs) is a wire
  writer driven by field tables, plus a schema-less reader for responses; `src/telemetry/otlp-proto.ts` holds the
  tables of exactly the messages Whippet fills. The writer walks the OTLP/JSON object the JSON exporter already
  builds, so both encodings share one mapping from spans, metrics and log records, and a protobuf bug cannot make
  the two disagree on content. Fields are written in field-number order and proto3 defaults are left out, as the
  reference encoders do; oneof members (`AnyValue`, `as_int`/`as_double`) and `optional` fields (`sum`, `min`,
  `max` of a histogram point) are written even when zero; `bucket_counts` and `explicit_bounds` are packed.
  64-bit values come from the JSON mapping's decimal strings through `BigInt`, so nanosecond times stay exact.
- **JSON stays the default.** The exporter specification says the default SHOULD be `http/protobuf`; Whippet keeps
  `http/json` because every existing setup and test sends JSON, collectors take both on port 4318, and the protobuf
  body is built from the JSON object (one more pass). An operator who wants protobuf sets the option or the
  standard variable. Revisit if a backend that only takes protobuf turns up.

## Not chosen

- `protobufjs` or generated code from `@opentelemetry/otlp-transformer`: a dependency (and its code generation) for
  about 30 message fields that change rarely and only by addition; the byte-exact tests catch a wrong number.
- **gRPC.** It needs HTTP/2 with trailers, which `fetch` does not expose, and a gRPC client would be a dependency.
  OTLP/HTTP reaches the same collectors. `OTEL_EXPORTER_OTLP_PROTOCOL=grpc` is warned about at startup ("the OTLP
  protocol is "grpc", which Whippet does not support") and the export goes over HTTP with the configured encoding;
  an endpoint on port 4317 then fails like any unreachable collector.

## Tests

`test/telemetry/protobuf.test.ts`: scalars (varint 300 as `ac 02`, `-1` as ten bytes, doubles, empty strings and
`false` in a oneof), a whole `ExportTraceServiceRequest`, a monotonic sum and a log record compared byte for byte with
encodings worked out by hand from the field numbers; a decode round trip of a span with every field Whippet fills,
gauges, up-down sums, histograms (packed buckets and bounds, an empty one without min and max) and nested log
attributes, read with the schema-less reader; truncated and unsupported input; the exporter sending plain and
gzipped protobuf to a fake collector and reading a protobuf partial success.
