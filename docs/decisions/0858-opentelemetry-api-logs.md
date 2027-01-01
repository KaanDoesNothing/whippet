# 0858: Log records emitted through `@opentelemetry/api`

**Status:** accepted, 2027-01-01. Part of item 3 of [0024](0024-loop-wave-six.md); closes the logs half of gap 1 of
[0832](0832-opentelemetry-api-bridge-tests-and-gaps.md).

## Which package

The brief for this item named `logs.getLogger` of `@opentelemetry/api-logs`. That package is still 0.x and marked
experimental; since 1.10.0 the logs API (`logs`, `Logger`, `LogRecord`, `SeverityNumber`, with a proxy logger
provider) is part of `@opentelemetry/api` itself, the package the bridge already loads. The bridge uses that, so no
dependency is added, and bridges logs only when the loaded copy has `logs` (1.9 has not; traces and metrics still
work there). `@opentelemetry/api-logs` keeps its own global and is not bridged.

## Decision

With `telemetry.otelApi: true`, the bridge registers a logger provider with `logs.setGlobalLoggerProvider`, under the
registration rules of 0830 and 0855.

- **Where records go.** To the OTLP log export of 0761, so only while `telemetry.logs` is on with the `otlp`
  exporter; otherwise `enabled()` is false and records are dropped, as with no SDK. The level of the `logging` option
  applies: a record below it is dropped, and one with no or an unspecified severity is kept, since it cannot be
  compared.
- **Fields.** Each logger has its library's scope, and records are grouped into one `scopeLogs` entry per scope,
  Whippet's first. The severity number and text, the body (any value; bytes as base64), the event name (`eventName`,
  field 12 of `LogRecord`, added to the protobuf table), the timestamps and the attributes are kept. `exception`
  becomes the `exception.*` attributes, as `recordException` does (0831). The trace and span come from the record's
  context, else the active one.
- **Redaction.** Attributes and body go through the logger's redaction (`logging.redact` and the built-in secret
  keys, credentials removed from text), as `log` records do: a library's record must not export what the app's own
  could not.

Scope attributes (`LoggerOptions.attributes`) are not exported.
