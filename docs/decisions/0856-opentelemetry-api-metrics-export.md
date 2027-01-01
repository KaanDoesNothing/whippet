# 0856: Exporting metrics of other scopes

**Status:** accepted, 2027-01-01. Part of [0855](0855-opentelemetry-api-metrics.md).

## OTLP

`MetricSnapshot` gained an optional `scope`. `encodeMetrics` groups metrics into one `scopeMetrics` entry per
instrumentation scope, Whippet's own (`whippet-lang`) first, with the grouping `encodeSpans` already used (0831), now
shared as `byScope` in `otlp.ts`. The protobuf encoding needed no change: it encodes the same JSON shape. A scope
without metrics is left out, so an export with no metrics has an empty `scopeMetrics` list.

## Prometheus

The OpenTelemetry Prometheus compatibility specification is followed further than before:

- **Scope labels.** Every series of a library's metric carries `otel_scope_name` and, when there is one,
  `otel_scope_version`, so two libraries' metrics of one name stay separate series in one family. Whippet's own
  metrics carry no scope labels, as before, so existing dashboards keep working.
- **Units.** The specification's unit table is used whole (`min` to `minutes`, `KiBy` to `kibibytes`, `Cel` to
  `celsius` and so on), `a/b` becomes `a_per_b` with the per-unit table (`s` to `second`), annotations in braces are
  dropped, `1` becomes `_ratio` on gauges, and an unknown unit is added as written after the usual character
  escaping. Before, only `s`, `ms`, `By` and `%` were spelt out and other units dropped; none of Whippet's own metrics
  uses another unit, so their names do not change.
- Escaping of names, label names, label values and help text is unchanged (0726).

Observable instruments are read when the endpoint is scraped, through the same `collectMetrics`; workers send their
snapshots, scope included, to the supervisor as JSON (0727).
