# 0725: Metrics

**Status:** accepted, 2026-12-31. Part of [0720](0720-telemetry-without-an-sdk.md).

## Instruments

`counter`, `upDownCounter`, `histogram` (explicit bounds; seconds by default with the bounds the HTTP conventions
advise) and `gauge` (a callback read at collection, which may be async). Totals are cumulative from process start,
kept in memory per attribute set. A name keeps its kind; asking for it as another kind throws. A gauge registered
again replaces the callback (a second plugin in a test process).

**Cardinality limit:** 2000 attribute sets per instrument; later sets go to one series with
`otel.metric.overflow=true`, which is what the OpenTelemetry metrics SDK specification prescribes. Route templates,
not paths, are used as attributes, so the limit is a guard rather than something an app normally reaches.

## What the framework records

| Metric                             | Kind            | Attributes                                                                           |
| ---------------------------------- | --------------- | ------------------------------------------------------------------------------------ |
| `http.server.request.duration` (s) | histogram       | `http.request.method`, `http.route`, `http.response.status_code`, `error.type` (5xx) |
| `http.server.active_requests`      | up-down counter | `http.request.method`                                                                |
| `db.client.operation.duration` (s) | histogram       | `db.system.name`, `db.operation.name`, `db.collection.name`, `error.type`            |
| `whippet.cache.lookups`            | counter         | `whippet.cache.name`, `whippet.cache.result`                                         |
| `whippet.jobs.processed`           | counter         | `whippet.job.name`, `whippet.job.outcome`                                            |
| `whippet.jobs.duration` (s)        | histogram       | the same                                                                             |
| `whippet.jobs.queue.depth`         | gauge           | `whippet.job.state` (from the queue backend's counts)                                |
| `whippet.live.connections`         | gauge           | open push streams of this process                                                    |

The cache hit ratio is left to the query (`hit / total` of `whippet.cache.lookups`), not a gauge: a ratio of
cumulative counters cannot be summed across workers, the counters can. Job queue depth comes from the backend, so
with a shared SQLite or Redis queue every worker reports the same depth; take the maximum, not the sum.

`metrics: false` (or `OTEL_METRICS_EXPORTER=none`) turns the framework's metrics off; instruments the app makes
itself still record and are still read by the endpoint.

## Export

Over OTLP when the exporter is `"otlp"`: every `metrics.interval` (default 60 s, `OTEL_METRIC_EXPORT_INTERVAL`) the
totals are collected and posted to `/v1/metrics` with cumulative temporality, through the same retrying exporter as
spans (0722), with at most four exports waiting.
