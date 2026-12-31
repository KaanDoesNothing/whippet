# 0761: The OpenTelemetry logs signal

**Status:** accepted, 2026-12-31. Item 4 of [0020](0020-next-wave.md). Closes gap 2 of
[0729](0729-devtools-waterfall-overhead-and-gaps.md); extends [0583](0583-logging.md) and [0584](0584-request-ids-and-ctx-log.md).

Checked against the logs data model (https://opentelemetry.io/docs/specs/otel/logs/data-model/), `logs.proto` and the
exception attributes of the semantic conventions.

## Decision

When telemetry exports over OTLP (`exporter: "otlp"`), every record of `log`, `ctx.log` and the framework's own
logger is also sent to `<endpoint>/v1/logs` (`OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`) as an `ExportLogsServiceRequest`,
through the same batching exporter as spans: batches of 512, a bound of 2048 waiting records, the same retries,
backoff, timeout, protocol and compression (0760). On by default with telemetry, off with `telemetry.logs: false`
or `OTEL_LOGS_EXPORTER=none`; never without the `telemetry` option, and not with the console exporter (it would
log its own records again).

- **Where records come from:** a process-wide tap in the logger (`setLogTap`), called for every record from its
  level up whatever channels the record goes to, after redaction and before the channels. Its level is
  `logging.level`, else the logger's own default (`debug` in development, `info` in production). It is called
  synchronously, so it sees the current span of the code that logged. With no tap installed the logger does one
  `null` check more per record.
- **The record:** `time_unix_nano` from the record's time, `observed_time_unix_nano` when the tap saw it,
  `severity_number` 5, 9, 13 or 17 with `severity_text` `DEBUG`, `INFO`, `WARN`, `ERROR`, the message as a string
  `body`, the fields as attributes (nested objects as `kvlist_value`, arrays as `array_value`, `null` as an empty
  value, nesting cut at eight levels), the request id as `whippet.request_id`, and an `error` field (already
  `{ name, message, stack }` from the redaction) as `exception.type`, `exception.message` and
  `exception.stacktrace`.
- **Trace context:** the `traceId`/`spanId` fields that `ctx.log` binds (0723) become the record's `trace_id` and
  `span_id` and leave the attributes; without them, the current span's ids are used, so `log` called inside a job
  run or a `span()` lands in that trace too. `flags` carries the sampled bit.
- Redaction is the logger's (secret names plus `logging.redact`): the collector sees exactly what the channels see.

## Not chosen

- A `driver: "otlp"` channel in `logging.channels`: it would make the user wire the collector twice and would miss
  records sent with `log.channel("audit")` to other channels. A channel can still be added later for apps that want
  to choose which records leave.
- Exporting the console exporter's span records as logs: they are a debugging aid, not application logs.
