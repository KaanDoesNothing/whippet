/**
 * The OTLP/HTTP exporter against a fake collector (decision 0722): spec-shaped bodies, retries of 408/429/5xx with
 * `Retry-After`, no retry of other statuses or of a partial success, and a bounded queue. Also the `telemetry`
 * option and its environment variables (decision 0724).
 */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { batchExporter, retryAfter } from "../../src/telemetry/exporter";
import { encodeSpans } from "../../src/telemetry/otlp";
import { parseHeaderList, resourceFromEnv, telemetryConfig } from "../../src/telemetry/config";
import type { FinishedSpan } from "../../src/telemetry/tracer";

interface Received {
  readonly path: string;
  readonly headers: Headers;
  readonly body: unknown;
}

const received: Received[] = [];
let answers: (() => Response)[] = [];
const collector = Bun.serve({
  port: 0,
  async fetch(request) {
    received.push({ path: new URL(request.url).pathname, headers: request.headers, body: await request.json() });
    const next = answers.shift();
    return next === undefined ? Response.json({}) : next();
  },
});
const url = `${collector.url.origin}/v1/traces`;

afterAll(() => {
  void collector.stop(true);
});

beforeEach(() => {
  received.length = 0;
  answers = [];
});

const span = (name: string): FinishedSpan => ({
  traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
  spanId: "00f067aa0ba902b7",
  parentSpanId: null,
  traceState: null,
  name,
  kind: 2,
  startTime: 1,
  endTime: 2,
  attributes: {},
  events: [],
  links: [],
  status: { code: 0 },
});

const sleeps: number[] = [];
const warnings: string[] = [];
const exporter = (extra: Partial<Parameters<typeof batchExporter<FinishedSpan>>[0]> = {}) =>
  batchExporter<FinishedSpan>({
    url,
    headers: { "api-key": "k" },
    encode: (spans) => encodeSpans(spans, { "service.name": "test" }),
    warn: (message) => warnings.push(message),
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    ...extra,
  });

describe("exporter", () => {
  test("posts OTLP JSON with the configured headers, in batches", async () => {
    const spans = exporter({ maxBatch: 2 });
    spans.add(span("a"));
    spans.add(span("b"));
    spans.add(span("c"));
    await spans.shutdown();
    expect(received).toHaveLength(2);
    expect(received[0]?.path).toBe("/v1/traces");
    expect(received[0]?.headers.get("content-type")).toBe("application/json");
    expect(received[0]?.headers.get("api-key")).toBe("k");
    expect(received[0]?.body).toMatchObject({
      resourceSpans: [
        {
          resource: { attributes: [{ key: "service.name", value: { stringValue: "test" } }] },
          scopeSpans: [{ scope: { name: "whippet-lang" }, spans: [{ name: "a" }, { name: "b" }] }],
        },
      ],
    });
    expect(spans.pending()).toBe(0);
  });

  test("retries 503 with Retry-After and 429 with backoff, then succeeds", async () => {
    sleeps.length = 0;
    answers = [
      () => new Response("", { status: 503, headers: { "retry-after": "2" } }),
      () => new Response("", { status: 429 }),
      () => Response.json({}),
    ];
    const spans = exporter({ backoff: 100 });
    spans.add(span("a"));
    await spans.flush();
    expect(received).toHaveLength(3);
    expect(sleeps[0]).toBe(2000);
    expect(sleeps[1]).toBeGreaterThanOrEqual(100);
    expect(sleeps[1]).toBeLessThanOrEqual(200);
    expect(spans.dropped()).toBe(0);
  });

  test("gives up after the retries and counts the batch as dropped", async () => {
    answers = Array.from({ length: 5 }, () => () => new Response("", { status: 502 }));
    warnings.length = 0;
    const spans = exporter({ retries: 2, backoff: 1 });
    spans.add(span("a"));
    await spans.flush();
    expect(received).toHaveLength(3);
    expect(spans.dropped()).toBe(1);
    expect(warnings[0]).toContain("gave up");
  });

  test("never retries 400, and drops the batch", async () => {
    answers = [() => new Response("bad", { status: 400 })];
    const spans = exporter();
    spans.add(span("a"));
    await spans.flush();
    expect(received).toHaveLength(1);
    expect(spans.dropped()).toBe(1);
  });

  test("a partial success is logged and not retried", async () => {
    warnings.length = 0;
    answers = [() => Response.json({ partialSuccess: { rejectedSpans: "2", errorMessage: "too old" } })];
    const spans = exporter();
    spans.add(span("a"));
    await spans.flush();
    expect(received).toHaveLength(1);
    expect(warnings[0]).toBe("whippet telemetry: the collector rejected 2 items: too old");
  });

  test("an unreachable collector is retried, warned about once a minute, and dropped", async () => {
    warnings.length = 0;
    const spans = exporter({ url: "http://127.0.0.1:9/v1/traces", retries: 1, backoff: 1, timeout: 500 });
    spans.add(span("a"));
    await spans.flush();
    spans.add(span("b"));
    await spans.flush();
    expect(spans.dropped()).toBe(2);
    expect(warnings.filter((warning) => warning.includes("could not reach"))).toHaveLength(1);
  });

  test("the queue is bounded; a full batch is sent at once", async () => {
    const spans = exporter({ maxQueue: 3, maxBatch: 3, delay: 60_000 });
    for (let i = 0; i < 5; i++) spans.add(span(String(i)));
    expect(spans.dropped()).toBe(2);
    await Bun.sleep(50);
    expect(received).toHaveLength(1);
    await spans.shutdown();
  });

  test("the timer sends what waits", async () => {
    const spans = exporter({ delay: 20 });
    spans.add(span("a"));
    await Bun.sleep(80);
    expect(received).toHaveLength(1);
    await spans.shutdown();
  });

  test("Retry-After as seconds or an HTTP date", () => {
    expect(retryAfter("3")).toBe(3000);
    expect(retryAfter(null)).toBeNull();
    expect(retryAfter(" ")).toBeNull();
    expect(retryAfter("soon")).toBeNull();
    expect(retryAfter(new Date(10_000).toUTCString(), 4000)).toBe(6000);
  });
});

describe("telemetry option", () => {
  test("off without the option, with false, or with OTEL_SDK_DISABLED", () => {
    expect(telemetryConfig(undefined, {})).toBeNull();
    expect(telemetryConfig(false, {})).toBeNull();
    expect(telemetryConfig(true, { OTEL_SDK_DISABLED: "true" })).toBeNull();
  });

  test("defaults", () => {
    expect(telemetryConfig(true, {})).toEqual({
      exporter: "otlp",
      tracesUrl: "http://localhost:4318/v1/traces",
      metricsUrl: "http://localhost:4318/v1/metrics",
      tracesHeaders: {},
      metricsHeaders: {},
      sampleRate: 1,
      metrics: true,
      metricsExport: true,
      endpoint: false,
      token: null,
      interval: 60_000,
      timeout: 10_000,
      resource: { "service.name": "whippet-app" },
      otelApi: false,
      warnings: [],
      logs: true,
      signals: {
        traces: { url: "http://localhost:4318/v1/traces", headers: {}, protocol: "http/json", compression: "none" },
        metrics: { url: "http://localhost:4318/v1/metrics", headers: {}, protocol: "http/json", compression: "none" },
        logs: { url: "http://localhost:4318/v1/logs", headers: {}, protocol: "http/json", compression: "none" },
      },
    });
  });

  test("the config, then the environment on top", () => {
    const config = telemetryConfig(
      {
        serviceName: "shop",
        exporter: "console",
        endpoint: "https://collector.example.com/",
        headers: { team: "web" },
        sampleRate: 0.5,
        metrics: { endpoint: true, token: "t".repeat(16), interval: "15s" },
      },
      {},
    );
    expect(config).toMatchObject({
      exporter: "console",
      tracesUrl: "https://collector.example.com/v1/traces",
      tracesHeaders: { team: "web" },
      sampleRate: 0.5,
      metricsExport: false,
      endpoint: true,
      token: "t".repeat(16),
      interval: 15_000,
      resource: { "service.name": "shop" },
    });
    const env = {
      OTEL_SERVICE_NAME: "shop-prod",
      OTEL_EXPORTER_OTLP_ENDPOINT: "http://otel:4318",
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "http://traces:4318/v1/traces",
      OTEL_EXPORTER_OTLP_HEADERS: "api-key=a%20b,team=ops",
      OTEL_EXPORTER_OTLP_METRICS_HEADERS: "only=metrics",
      OTEL_TRACES_EXPORTER: "otlp",
      OTEL_TRACES_SAMPLER: "parentbased_traceidratio",
      OTEL_TRACES_SAMPLER_ARG: "0.1",
      OTEL_METRIC_EXPORT_INTERVAL: "5000",
      OTEL_EXPORTER_OTLP_TIMEOUT: "2000",
      OTEL_RESOURCE_ATTRIBUTES: "deployment.environment.name=prod",
      OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
    };
    expect(telemetryConfig({ serviceName: "shop", exporter: "console", sampleRate: 1 }, env)).toMatchObject({
      exporter: "otlp",
      tracesUrl: "http://traces:4318/v1/traces",
      metricsUrl: "http://otel:4318/v1/metrics",
      tracesHeaders: { "api-key": "a b", team: "ops" },
      metricsHeaders: { "api-key": "a b", team: "ops", only: "metrics" },
      sampleRate: 0.1,
      interval: 5000,
      timeout: 2000,
      resource: { "deployment.environment.name": "prod", "service.name": "shop-prod" },
      warnings: [],
      signals: { traces: { protocol: "http/protobuf" }, logs: { url: "http://otel:4318/v1/logs" } },
    });
  });

  test.each([
    ["always_on", 1],
    ["parentbased_always_off", 0],
    ["traceidratio", 0.3],
  ])("OTEL_TRACES_SAMPLER=%s", (sampler, rate) => {
    expect(
      telemetryConfig({ sampleRate: 0.7 }, { OTEL_TRACES_SAMPLER: sampler, OTEL_TRACES_SAMPLER_ARG: "0.3" })
        ?.sampleRate,
    ).toBe(rate);
  });

  test("OTEL_TRACES_EXPORTER=none and OTEL_METRICS_EXPORTER=none", () => {
    expect(telemetryConfig(true, { OTEL_TRACES_EXPORTER: "none", OTEL_METRICS_EXPORTER: "none" })).toMatchObject({
      exporter: false,
      metrics: false,
      metricsExport: false,
    });
    expect(telemetryConfig({ metrics: false }, {})?.metrics).toBe(false);
  });

  test.each([
    [{ sampleRate: 2 }, "whippet: telemetry.sampleRate: must be a number from 0 to 1."],
    [{ exporter: "zipkin" }, 'whippet: telemetry.exporter: "zipkin" is not an exporter.'],
    [{ endpoint: "ftp://x" }, 'whippet: telemetry.endpoint: "ftp://x" is not an http(s) URL.'],
    [{ endpoint: "nope" }, 'whippet: telemetry.endpoint: "nope" is not an http(s) URL.'],
    [{ metrics: { token: "short" } }, "whippet: telemetry.metrics.token: must be a string of at least 16 characters."],
    [{ serviceName: "" }, "whippet: telemetry.serviceName: must be a non-empty string."],
    ["yes", "whippet: telemetry: must be true, false or an object."],
  ])("refuses %j", (option, message) => {
    // Deliberately wrong values, as a JavaScript config could pass them.
    expect(() => telemetryConfig(option as never, {})).toThrow(message);
  });

  test("header and resource lists", () => {
    expect(parseHeaderList("a=1, b = two ,bad,=x,c=%E0%A4%A")).toEqual({ a: "1", b: "two", c: "%E0%A4%A" });
    expect(parseHeaderList(undefined)).toEqual({});
    expect(resourceFromEnv({ OTEL_RESOURCE_ATTRIBUTES: "k=v" })).toEqual({ k: "v" });
  });
});
