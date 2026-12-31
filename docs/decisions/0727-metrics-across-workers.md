# 0727: Metrics across workers

**Status:** accepted, 2026-12-31. Part of [0720](0720-telemetry-without-an-sdk.md), with [0700](0700-workers.md).

Under `whippet start --workers N` every worker listens on the shared port, so a Prometheus scrape reaches whichever
worker the kernel picks. Per-process endpoints would return a random worker's totals on each scrape, which makes
rates and counters meaningless.

## Decision: aggregate through the supervisor

The worker that receives the scrape asks its supervisor over the existing IPC channel:

1. worker → supervisor `{ type: "metrics-request", id }`;
2. supervisor → every current worker `{ type: "metrics-collect", id, worker }`;
3. each worker → supervisor `{ type: "metrics-snapshot", id, worker, metrics }` (the JSON-safe snapshots of
   `collectMetrics`);
4. supervisor → the asking worker `{ type: "metrics-result", id, workers }`, sorted by worker number, once every
   worker answered or after 2 s with those that did.

The asking worker writes all of them in one exposition with a `worker="<n>"` label per series, so Prometheus sums or
breaks down by worker as usual. If the supervisor does not answer within 3 s, the worker answers with its own metrics
(labelled with its number). The relay is on only when `WHIPPET_WORKERS` is above 1 and the process has an IPC
channel; a single process answers directly.

Merging in the supervisor (summing counters, adding histogram buckets) was not chosen: per-worker series keep
gauges such as live connections meaningful, need no merge rules for each kind, and Prometheus aggregates them
anyway.

OTLP metrics are pushed by each worker separately, told apart by `service.instance.id` and `whippet.worker.id`
(0724); the backend aggregates. Spans need nothing: each worker exports its own.

During a rolling restart the supervisor asks the workers in its slots at that moment, so the old worker of a slot
being replaced is left out of one scrape and counters of a replaced worker start again from zero, which Prometheus'
`rate()` treats as a counter reset.
