# 0855: Metrics made through `@opentelemetry/api`

**Status:** accepted, 2027-01-01. Item 3 of [0024](0024-loop-wave-six.md); closes gap 1 of
[0832](0832-opentelemetry-api-bridge-tests-and-gaps.md) for metrics. Export in [0856](0856-opentelemetry-api-metrics-export.md),
baggage in [0857](0857-baggage.md), logs in [0858](0858-opentelemetry-api-logs.md), tests and gaps in
[0859](0859-opentelemetry-api-metrics-tests-and-gaps.md). Checked against `@opentelemetry/api` 1.10.0 (its type
declarations and `dist` sources) and the JavaScript metrics SDK's behaviour where the API leaves it open.

## Decision

With `telemetry.otelApi: true`, the bridge (0830) also registers a meter provider with `metrics.setGlobalMeterProvider`.
An instrument made through the API is a Whippet metric (0725) under the library's instrumentation scope, so it is in
the OTLP metrics export and on the Prometheus endpoint with Whippet's own. No new option: the same switch, because a
library that both traces and measures should not need two settings, and the rules of 0830 hold unchanged.

- **Same registration rules.** The meter (and logger, 0858) provider join the globals checked before registering:
  when an SDK registered any of `trace`, `context`, `propagation`, `metrics` or `logs`, nothing is registered and one
  warning names what was found. Registering some signals and leaving others to the SDK was rejected: an app would get
  traces in one backend and metrics in another without having asked for it. Stopping telemetry unregisters exactly
  what was registered; the providers are made once per copy of the API and registered again on a restart.
- **One meter per scope.** `getMeter(name, version)` returns one meter per name and version; an empty name becomes
  `unknown`, as the SDK does. Whippet's instrument registry is keyed by scope and name, so a library's
  `http.server.request.duration` never merges with Whippet's own.
- **Instruments.** Counter, up-down counter, histogram and gauge (the synchronous gauge keeps the last value per
  attribute set) map onto Whippet's counter, up-down counter, histogram and gauge kinds; the observable counter,
  up-down counter and gauge onto the same kinds read through callbacks. Names are case-insensitive within a meter: the
  same name and kind returns the same instrument; another kind warns once (`whippet: telemetry.otelApi: ...`) and
  returns an instrument that records nothing, never a throw into library code.
- **Values as the SDK takes them.** Non-finite values are dropped; an instrument with `valueType: ValueType.INT`
  truncates; negative values of counters and histograms are dropped. Attributes go through the trace bridge's
  `attributesOf` (values OTLP cannot carry are dropped). The cardinality limit of 0725 (2000 attribute sets, then
  `otel.metric.overflow`) applies to every instrument.
- **Histogram buckets** come from `advice.explicitBucketBoundaries` when given (sorted, infinities and repeats
  removed, as the SDK does), else the SDK's default boundaries (0 to 10000 in 15 steps, `SDK_BUCKETS`), not
  Whippet's second-based ones: an instrumentation without advice expects the SDK's.
- **Observable callbacks run at collection time**, that is, at each OTLP export and each Prometheus scrape. Whippet's
  `collectMetrics` now passes one object per collection to each callback instrument, so a batch callback
  (`addBatchObservableCallback`) runs once per collection however many observables it serves, and observes only those
  it was registered with. A callback that throws or rejects loses its own observations only; the last observation of
  an attribute set wins.
- **Off when unregistered.** While the bridge is not registered, instruments a library kept record nothing and
  callbacks are not called, as with no SDK.

The API context argument of `add` and `record` (exemplars) is ignored: Whippet records no exemplars.
