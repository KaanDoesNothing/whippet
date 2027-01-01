---
title: Observability
description: "OpenTelemetry traces, metrics and logs without an SDK: request, load, render, query, job and fetch spans over OTLP/HTTP (JSON or protobuf), W3C traceparent, log records, a Prometheus endpoint and the DevTools waterfall."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

The `telemetry` option turns on OpenTelemetry traces, metrics and logs. Whippet then records a span for every request and for the work inside it (middleware, `@route` loads, render, live actions, server routes, database queries, `cached()` lookups, jobs, emails and outgoing `fetch` calls), sends them and your `log` records to an OpenTelemetry collector over OTLP/HTTP, and keeps request, job, cache and query metrics that Prometheus can read. There is no SDK to install:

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

Work stopped by an abort, such as a load whose visitor left ([cancellation](/guides/streaming#cancellation)), is not a failure: its span gets `whippet.cancelled: true` and keeps an unset status, with no `exception` event. So does the request span of a client that disconnected before its answer was ready.

A request that arrives with a [W3C `traceparent` header](https://www.w3.org/TR/trace-context/) continues that trace; `tracestate` is carried along. Every outgoing `fetch` gets `traceparent` (unless you set one), so the services you call join the trace. A trace that starts at Whippet has the request id as its trace id: the id an error page shows is the trace to look up. `ctx.log` records carry `traceId` and `spanId` too.

A job runs in a trace of its own, linked to the span that queued it: the queue stores the `traceparent` with the job, so a backend shows the request that caused the job and the run as one story, however long the job waited. In the same way, the `live refresh` span of a component that listens to a topic links to the span that called `publish()`: an order saved by one visitor and the refreshes it caused on other visitors' pages show up together.

Requests answered before routing get a short span named by what answered them, with `whippet.answered_by` saying the same:

| Span | Answered by |
| --- | --- |
| `GET static` | a file from `public/` |
| `GET prerendered` | an HTML file from `public/`, such as a prerendered page |
| `GET asset` | images, fonts, stylesheets and Open Graph images under `/_whippet` |
| `GET script` | the browser runtime, its chunks, navigation and the other scripts |
| `GET rule` | a route rule: a redirect or a CORS preflight |
| `POST refused` | a cross-site or oversized form post |
| `GET maintenance` | maintenance mode |
| `GET overload` | overload protection refusing a request |

Health checks are counted in the metrics but get no span, so a probe every few seconds does not bury real traces. These spans end when the response is ready; a large file's body is still being sent after that.

Spans are sent in batches of up to 512, at least every five seconds, to `<endpoint>/v1/traces`, as OTLP/HTTP JSON by default or protobuf with `protocol: "http/protobuf"`, and gzipped with `compression: "gzip"`. A collector that answers 408, 429, 502, 503 or 504, or cannot be reached, is retried up to five times with exponential backoff, or after the `Retry-After` it asks for. At most 2048 spans wait; more are dropped and counted, so a collector outage cannot fill the server's memory. Stopping the server sends what is waiting.

### Logs

With `exporter: "otlp"`, every record of `log` and `ctx.log` is also sent to `<endpoint>/v1/logs` as an [OpenTelemetry log record](https://opentelemetry.io/docs/specs/otel/logs/data-model/), from the level of the `logging` option up (`debug` in development, `info` in production, unless you set `logging.level`):

- the message is the body, the level the severity (`DEBUG` 5, `INFO` 9, `WARN` 13, `ERROR` 17);
- the fields are the attributes, after the same redaction as the channels, with nested objects kept as nested values; an `error` field becomes `exception.type`, `exception.message` and `exception.stacktrace`, and the request id `whippet.request_id`;
- the record carries the trace and span of the code that logged, so a backend shows it inside the request's trace.

Records go through the same batching and retries as spans. Your `logging` channels keep writing as before; `logs: false` keeps records out of the collector.

### Metrics

| Metric | Type | Attributes |
| --- | --- | --- |
| `http.server.request.duration` | histogram, seconds | method, route, status code, `error.type` for 5xx; `whippet.answered_by` instead of the route for requests answered before routing |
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

### Libraries that use `@opentelemetry/api`

Many libraries and instrumentations trace through [`@opentelemetry/api`](https://www.npmjs.com/package/@opentelemetry/api), which records nothing until an SDK registers itself. With `otelApi: true`, Whippet registers itself instead, so those spans join Whippet's traces. Install the package (`bun add @opentelemetry/api`, version 1.9 or later) and turn the option on:

::Snippet(file="framework/config-telemetry-otel-api.ts")

A span started through the API is then a Whippet span: a child of the current request's span (or of the job, load or query span it runs in), exported with the rest of the trace under the library's own name and version. It works both ways: a `span()` or database query inside `startActiveSpan` is a child of the API span, and `trace.getActiveSpan()` returns the request's span. `propagation.inject` and `extract` write and read the same `traceparent` and `tracestate` as Whippet's own requests, and `recordException` adds an `exception` event named as the [semantic conventions](https://opentelemetry.io/docs/specs/semconv/exceptions/exceptions-spans/) say, without credentials.

::Snippet(file="framework/telemetry-otel-api.ts")

Metrics, baggage and logs made through the API are bridged too:

- **Metrics.** An instrument from `metrics.getMeter(name, version)` (counter, up-down counter, histogram, gauge, and the observable counter, up-down counter and gauge) is one of Whippet's metrics, under the library's name and version. Over OTLP each library's metrics come in their own `scopeMetrics` entry; on `/_whippet/metrics` each series carries `otel_scope_name` and `otel_scope_version` labels. Observable callbacks, batch callbacks included, run at every export and scrape. A histogram's buckets come from its `advice.explicitBucketBoundaries`, else the SDK's defaults (0 to 10000). Values follow the SDK: integer instruments truncate, and counters and histograms drop negative values.
- **Baggage.** A request's `baggage` header is the active baggage while it is handled, so `propagation.getActiveBaggage()` reads it, and Whippet's `fetch` (with `fetch` lines) sends the current baggage on, within the W3C limits of 64 entries and 8192 bytes. Whippet never copies baggage into span attributes: it comes from the caller and often carries user ids. Read an entry and set the attribute yourself when you want it.
- **Logs.** Records a library emits with `logs.getLogger(name, version).emit(...)` (in the package since 1.10) go to `<endpoint>/v1/logs` with Whippet's own, under the library's name, with the same level and redaction, while `logs` is on.

::Snippet(file="framework/telemetry-otel-api-metrics.ts")

Without the option, Whippet never imports the package. If an OpenTelemetry SDK (such as `NodeSDK`) already registered a tracer provider, context manager, propagator, meter provider or logger provider, Whippet registers none of them and warns at startup: what is made through the API then goes to that SDK, not to Whippet. A missing package is warned about too.

### In development

Under `whippet dev` every request is traced, whatever the config says, and kept for the [DevTools](/guides/devtools): the Page tab shows the request's spans as a waterfall (middleware, loads, queries, fetches, render) with their start and duration. Nothing is exported unless `telemetry` is set.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `serviceName` | `"whippet-app"` | `service.name` of every span and metric. |
| `exporter` | `"otlp"` | `"otlp"`, `"console"` (one log record per span through `logging`) or `false` (metrics endpoint only). |
| `endpoint` | `"http://localhost:4318"` | The collector; `/v1/traces`, `/v1/metrics` and `/v1/logs` are appended. |
| `headers` | `{}` | Headers of every export, such as an API key. |
| `protocol` | `"http/json"` | `"http/json"` or `"http/protobuf"`. |
| `compression` | `"none"` | `"gzip"` compresses every export. |
| `logs` | on | `false` keeps log records out of the collector. Only with `exporter: "otlp"`. |
| `sampleRate` | `1` | Share of new traces kept, from 0 to 1. A sampled parent's decision is followed. |
| `metrics` | on | `false` turns the framework's metrics off. |
| `metrics.endpoint` | `false` | Answers `GET /_whippet/metrics` (under the config's `path`). |
| `metrics.token` | none | Bearer token the endpoint requires, at least 16 characters. |
| `metrics.interval` | `"60s"` | How often metrics are sent over OTLP. |
| `otelApi` | `false` | Records spans, metrics and logs made with `@opentelemetry/api` with Whippet's own, and propagates baggage. Needs the package installed. |

`telemetry: true` takes every default; the [configuration reference](/reference/options#telemetry) lists every key, and records reach the collector through [logging](/guides/logging). The standard environment variables win over the config, so an operator can point a build elsewhere: `OTEL_SDK_DISABLED`, `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`, `OTEL_EXPORTER_OTLP_ENDPOINT` (and `_TRACES_ENDPOINT`, `_METRICS_ENDPOINT`, `_LOGS_ENDPOINT`), `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_EXPORTER_OTLP_PROTOCOL` and `OTEL_EXPORTER_OTLP_COMPRESSION` (each also per signal, such as `OTEL_EXPORTER_OTLP_LOGS_PROTOCOL`), `OTEL_EXPORTER_OTLP_TIMEOUT`, `OTEL_TRACES_EXPORTER` (`otlp`, `console`, `none`), `OTEL_METRICS_EXPORTER=none`, `OTEL_LOGS_EXPORTER=none`, `OTEL_TRACES_SAMPLER` with `OTEL_TRACES_SAMPLER_ARG`, and `OTEL_METRIC_EXPORT_INTERVAL`. A protocol of `grpc` is warned about at startup and the export goes over HTTP instead.

From `whippet-lang/telemetry`: `span(name, attributes, fn)` runs `fn` in a child span of the current one; `counter`, `upDownCounter`, `histogram` and `gauge` make instruments that the endpoint and the exporter include; `traceparent()` gives the current context for a channel `fetch` does not cover; `activeSpan()` adds attributes to the current span; `flushTelemetry()` sends what is waiting, for scripts that exit right away.

## Security

- **Never recorded:** request and response bodies, headers (so cookies and `Authorization`), statement texts and their parameters, email addresses. URLs lose their user and password, and query values under secret names are replaced with `[redacted]`, with the same names as [logging](/guides/logging#security), including your `logging.redact` list. Exception messages lose `Bearer` and `Basic` credentials.
- **The metrics endpoint is off by default.** With a `token`, it answers only `Authorization: Bearer <token>`, compared in constant time. Without one, it answers only connections from the machine itself, and refuses any request with `Forwarded`, `X-Forwarded-For` or `X-Real-IP`, because a reverse proxy on the same machine also connects from `127.0.0.1`. Behind a proxy, set a token.
- With `otelApi`, an incoming `baggage` header is the caller's data: Whippet passes it on to the services your `fetch` calls (it is how baggage works), but never records it. Send nothing secret in baggage, and do not trust it for identity.
- An incoming `traceparent` is trusted for linking traces, not for identity: the request id stays Whippet's own, and a client that asks for sampling only costs you that trace's spans.
- Attributes you add yourself are sent as they are: do not put secrets or personal data in them.

## Limits

- OTLP goes over HTTP only, as JSON or protobuf; gRPC is not implemented. Collectors take both encodings on port 4318.
- Requests answered by your own `onRequest` hooks, added to the Elysia app after Whippet, have no span. A request whose end Elysia never reports (such as a response from such a hook) is taken off `http.server.active_requests` once the server lets go of it, which can take a garbage collection.
- A refresh links to its publish only when the push stream and the refresh are served by the same process, and only to the newest publish when several arrive together.
- With `otelApi`, a meter taken with `metrics.getMeter` before Whippet has registered (at module load, before the plugin starts) records nothing, because the API has no stand-in meter provider as it has for tracers; take meters when the work runs. Observable callbacks have no time limit, so a slow one slows the scrape. Exemplars and scope attributes are not recorded, and an SDK cannot take some signals while Whippet takes others. `context.bind` binds functions but not event emitters. A library loaded through `require` that took its tracer before Whippet started may keep a tracer that records nothing, because the package's CommonJS and ES module copies each keep their own; libraries imported as ES modules are not affected.
- Each process keeps at most 2000 attribute sets per metric; more are counted under `otel.metric.overflow=true`.
- With tracing on and every trace exported, a page request costs a few percent more in the benchmark (`bun run bench`); with the `telemetry` option absent, the framework only checks one flag per hook.
