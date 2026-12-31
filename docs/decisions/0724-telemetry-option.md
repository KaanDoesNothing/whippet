# 0724: The `telemetry` option and the `OTEL_*` variables

**Status:** accepted, 2026-12-31. Part of [0720](0720-telemetry-without-an-sdk.md).

```ts
telemetry: {
  serviceName: "shop",
  exporter: "otlp", // "otlp" | "console" | false
  endpoint: "http://otel-collector:4318",
  headers: { "x-api-key": "…" },
  sampleRate: 0.2,
  metrics: { endpoint: true, token: Bun.env.METRICS_TOKEN, interval: "60s" }, // or false
}
```

- **Off when absent**, as every feature that is not a security protection (conventions). `true` takes the
  defaults: OTLP to `http://localhost:4318`, every trace, metrics on, the Prometheus endpoint off.
- **The environment wins** over the config, the opposite of most options: these variables are the operator's
  standard way to point any OpenTelemetry-instrumented service at a backend, and a built image should not need a
  rebuild for it. Read: `OTEL_SDK_DISABLED`, `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`,
  `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`,
  `OTEL_EXPORTER_OTLP_HEADERS` (and the per-signal headers), `OTEL_EXPORTER_OTLP_TIMEOUT`,
  `OTEL_EXPORTER_OTLP_PROTOCOL` (warned about, 0722), `OTEL_TRACES_EXPORTER`, `OTEL_METRICS_EXPORTER=none`,
  `OTEL_TRACES_SAMPLER` and `OTEL_TRACES_SAMPLER_ARG` (0721), `OTEL_METRIC_EXPORT_INTERVAL`.
- **Errors** use the startup format (0628), such as "whippet: telemetry.sampleRate: must be a number from 0 to 1.
  Use 0.1 to keep one new trace in ten." A metrics `token` must have at least 16 characters.
- **Resource:** `service.name`, `service.instance.id` (a UUID per process), `whippet.worker.id` under `--workers`,
  `process.pid`, `process.runtime.name` (`bun`) and version, `telemetry.sdk.name` (`whippet-lang`) and
  `telemetry.sdk.language` (`nodejs`, the closest value the conventions define), plus `OTEL_RESOURCE_ATTRIBUTES`.
- **Process-wide:** like `logging` and storage, the last plugin started in a process owns telemetry; starting a
  second one stops the first. The plugin's `onStop` stops it, sending what is waiting.
- **Redaction** reuses the logger's secret names plus `logging.redact` (0583).
