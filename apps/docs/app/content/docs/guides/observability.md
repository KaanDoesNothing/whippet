---
title: Observability
description: "OpenTelemetry traces and metrics without an SDK: request, load, render, query, job and fetch spans over OTLP/HTTP, W3C traceparent, a Prometheus endpoint and the DevTools waterfall."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

The `telemetry` option turns on OpenTelemetry traces and metrics. Whippet then records a span for every request and for the work inside it (middleware, `@route` loads, render, live actions, server routes, database queries, `cached()` lookups, jobs, emails and outgoing `fetch` calls), sends them to an OpenTelemetry collector over OTLP/HTTP, and keeps request, job, cache and query metrics that Prometheus can read. There is no SDK to install:

::Snippet(file="framework/config-telemetry.ts")

Your own spans and metrics come from `whippet-lang/telemetry`:

::Snippet(file="framework/telemetry-usage.ts")

::Callout(title="An experiment" tone="warning")
  Whippet is not ready for production and is not published. This page describes how the pieces behave so you can try them; it is not advice to run Whippet on a real site.

## How it works

### Traces

Each routed request gets a server span named by its route, such as `GET /users/:id`, with the method, path, status code and route as attributes ([OpenTelemetry's HTTP conventions](https://opentelemetry.io/docs/specs/semconv/http/http-spans/)). Spans inside it are its children:

- `middleware`, `load` (each `@route` section) and `render` for pages, `handler` for server routes, `blueprint` for blueprint endpoints, `live action` and `live refresh` for live components;
- one client span per database statement, named by its summary (`SELECT users`), with `db.system.name`, `db.operation.name` and `db.collection.name`;
- `cache <name>` for each `cached()` and page-cache lookup, with `whippet.cache.result` set to `hit`, `stale` or `miss`;
- one client span per outgoing `fetch`, from your code, libraries and `fetch` lines alike, and per `fetch` line answered in process;
- `email send` for each delivery, with the transport and the number of recipients;
- `send <queue>` when a job is queued, and `process <queue>` when it runs.

A request that arrives with a [W3C `traceparent` header](https://www.w3.org/TR/trace-context/) continues that trace; `tracestate` is carried along. Every outgoing `fetch` gets `traceparent` (unless you set one), so the services you call join the trace. A trace that starts at Whippet has the request id as its trace id: the id an error page shows is the trace to look up. `ctx.log` records carry `traceId` and `spanId` too.

A job runs in a trace of its own, linked to the span that queued it: the queue stores the `traceparent` with the job, so a backend shows the request that caused the job and the run as one story, however long the job waited.

Spans are sent in batches of up to 512, at least every five seconds, to `<endpoint>/v1/traces` as OTLP/HTTP JSON. A collector that answers 408, 429, 502, 503 or 504, or cannot be reached, is retried up to five times with exponential backoff, or after the `Retry-After` it asks for. At most 2048 spans wait; more are dropped and counted, so a collector outage cannot fill the server's memory. Stopping the server sends what is waiting.

### Metrics

| Metric | Type | Attributes |
| --- | --- | --- |
| `http.server.request.duration` | histogram, seconds | method, route, status code, `error.type` for 5xx |
| `http.server.active_requests` | up-down counter | method |
| `db.client.operation.duration` | histogram, seconds | system, operation, table |
| `whippet.cache.lookups` | counter | cache name, result (`hit`, `stale`, `miss`) |
| `whippet.jobs.processed` | counter | job, outcome (`done`, `retried`, `failed`) |
| `whippet.jobs.duration` | histogram, seconds | job, outcome |
| `whippet.jobs.queue.depth` | gauge | state (`waiting`, `running`, `failed`) |
| `whippet.live.connections` | gauge | none: open push streams |

The cache hit ratio is `hit / (hit + stale + miss)` of `whippet.cache.lookups`. With `exporter: "otlp"` the metrics are sent to `<endpoint>/v1/metrics` every minute as cumulative totals. With `metrics.endpoint: true`, `GET /_whippet/metrics` answers them in the Prometheus text format:

::Snippet(file="framework/metrics-output.txt")

Under `whippet start --workers`, the worker that receives a scrape asks the others through the supervisor and answers for all of them, each series with a `worker` label. OTLP exports go from each worker, told apart by `service.instance.id` and `whippet.worker.id`.

### In development

Under `whippet dev` every request is traced, whatever the config says, and kept for the [DevTools](/guides/devtools): the Page tab shows the request's spans as a waterfall (middleware, loads, queries, fetches, render) with their start and duration. Nothing is exported unless `telemetry` is set.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `serviceName` | `"whippet-app"` | `service.name` of every span and metric. |
| `exporter` | `"otlp"` | `"otlp"`, `"console"` (one log record per span through `logging`) or `false` (metrics endpoint only). |
| `endpoint` | `"http://localhost:4318"` | The collector; `/v1/traces` and `/v1/metrics` are appended. |
| `headers` | `{}` | Headers of every export, such as an API key. |
| `sampleRate` | `1` | Share of new traces kept, from 0 to 1. A sampled parent's decision is followed. |
| `metrics` | on | `false` turns the framework's metrics off. |
| `metrics.endpoint` | `false` | Answers `GET /_whippet/metrics` (under the config's `path`). |
| `metrics.token` | none | Bearer token the endpoint requires, at least 16 characters. |
| `metrics.interval` | `"60s"` | How often metrics are sent over OTLP. |

`telemetry: true` takes every default. The standard environment variables win over the config, so an operator can point a build elsewhere: `OTEL_SDK_DISABLED`, `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`, `OTEL_EXPORTER_OTLP_ENDPOINT` (and `_TRACES_ENDPOINT`, `_METRICS_ENDPOINT`), `OTEL_EXPORTER_OTLP_HEADERS` (and the per-signal ones), `OTEL_EXPORTER_OTLP_TIMEOUT`, `OTEL_TRACES_EXPORTER` (`otlp`, `console`, `none`), `OTEL_METRICS_EXPORTER=none`, `OTEL_TRACES_SAMPLER` with `OTEL_TRACES_SAMPLER_ARG`, and `OTEL_METRIC_EXPORT_INTERVAL`.

From `whippet-lang/telemetry`: `span(name, attributes, fn)` runs `fn` in a child span of the current one; `counter`, `upDownCounter`, `histogram` and `gauge` make instruments that the endpoint and the exporter include; `traceparent()` gives the current context for a channel `fetch` does not cover; `activeSpan()` adds attributes to the current span; `flushTelemetry()` sends what is waiting, for scripts that exit right away.

## Security

- **Never recorded:** request and response bodies, headers (so cookies and `Authorization`), statement texts and their parameters, email addresses. URLs lose their user and password, and query values under secret names are replaced with `[redacted]`, with the same names as [logging](/guides/logging#security), including your `logging.redact` list. Exception messages lose `Bearer` and `Basic` credentials.
- **The metrics endpoint is off by default.** With a `token`, it answers only `Authorization: Bearer <token>`, compared in constant time. Without one, it answers only connections from the machine itself, and refuses any request with `Forwarded`, `X-Forwarded-For` or `X-Real-IP`, because a reverse proxy on the same machine also connects from `127.0.0.1`. Behind a proxy, set a token.
- An incoming `traceparent` is trusted for linking traces, not for identity: the request id stays Whippet's own, and a client that asks for sampling only costs you that trace's spans.
- Attributes you add yourself are sent as they are: do not put secrets or personal data in them.

## Limits

- OTLP is sent as JSON over HTTP only; protobuf and gRPC are not implemented. Collectors accept JSON on the same port (4318). An `OTEL_EXPORTER_OTLP_PROTOCOL` other than `http/json` is warned about at startup.
- Requests answered before routing (static files, scripts, health checks, maintenance pages, refusals) have no span. Requests refused by overload protection are not counted.
- Each process keeps at most 2000 attribute sets per metric; more are counted under `otel.metric.overflow=true`.
- No logs signal: log records stay with the `logging` channels, with the trace and span ids as fields.
- With tracing on and every trace exported, a page request costs a few percent more in the benchmark (`bun run bench`); with the `telemetry` option absent, the framework only checks one flag per hook.
