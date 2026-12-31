/**
 * Metrics (decisions 0725 and 0726): instruments, the cardinality limit, the Prometheus text format and the OTLP
 * JSON encoding of metrics and spans.
 */
import { afterEach, describe, expect, test } from "bun:test";
import {
  MAX_SERIES,
  collectMetrics,
  counter,
  gauge,
  histogram,
  metricsOn,
  resetMetrics,
  setMetricsEnabled,
  upDownCounter,
} from "../../src/telemetry/metrics";
import {
  PROMETHEUS_CONTENT_TYPE,
  formatValue,
  labelName,
  metricName,
  prometheusText,
} from "../../src/telemetry/prometheus";
import { encodeMetrics, encodeSpans, keyValues, nanos } from "../../src/telemetry/otlp";
import type { FinishedSpan } from "../../src/telemetry/tracer";

afterEach(() => {
  resetMetrics();
  setMetricsEnabled(false);
});

describe("instruments", () => {
  test("counters, up-down counters and histograms keep totals per attribute set", async () => {
    const requests = counter("app.requests", { description: "Requests" });
    requests.add(1, { route: "/" });
    requests.add(2, { route: "/" });
    requests.add(-5, { route: "/" });
    requests.add(1, { route: "/a" });
    const open = upDownCounter("app.open");
    open.add(3);
    open.add(-1);
    const took = histogram("app.took", { unit: "s", bounds: [0.1, 1] });
    for (const value of [0.05, 0.1, 0.5, 3, Number.NaN]) took.record(value);
    const metrics = await collectMetrics();
    expect(metrics.find((metric) => metric.name === "app.requests")?.points).toEqual([
      { attributes: { route: "/" }, value: 3 },
      { attributes: { route: "/a" }, value: 1 },
    ]);
    expect(metrics.find((metric) => metric.name === "app.open")?.points).toEqual([{ attributes: {}, value: 2 }]);
    expect(metrics.find((metric) => metric.name === "app.took")).toMatchObject({
      kind: "histogram",
      bounds: [0.1, 1],
      points: [{ count: 4, sum: 3.65, min: 0.05, max: 3, buckets: [2, 1, 1] }],
    });
  });

  test("attribute order does not make a new series; a name keeps its kind", () => {
    const a = counter("app.same");
    a.add(1, { x: 1, y: 2 });
    counter("app.same").add(1, { y: 2, x: 1 });
    expect(() => histogram("app.same")).toThrow("already a counter");
  });

  test("past the limit, new attribute sets go to the overflow series", async () => {
    const many = counter("app.many");
    for (let i = 0; i < MAX_SERIES + 10; i++) many.add(1, { id: i });
    const points = (await collectMetrics())[0]?.points ?? [];
    expect(points).toHaveLength(MAX_SERIES + 1);
    expect(points.at(-1)).toEqual({ attributes: { "otel.metric.overflow": true }, value: 10 });
  });

  test("gauges are read at collection; one that throws reports nothing; a second registration replaces it", async () => {
    gauge("app.depth", {}, () => [{ value: 1 }]);
    gauge("app.depth", { unit: "{job}" }, () => Promise.resolve([{ value: 4, attributes: { state: "waiting" } }]));
    gauge("app.broken", {}, () => {
      throw new Error("down");
    });
    const metrics = await collectMetrics();
    expect(metrics.find((metric) => metric.name === "app.depth")?.points).toEqual([
      { attributes: { state: "waiting" }, value: 4 },
    ]);
    expect(metrics.find((metric) => metric.name === "app.broken")?.points).toEqual([]);
  });

  test("the framework's metrics switch", () => {
    expect(metricsOn()).toBe(false);
    setMetricsEnabled(true);
    expect(metricsOn()).toBe(true);
  });
});

describe("Prometheus text format", () => {
  test("names follow the OpenTelemetry compatibility rules", () => {
    expect(metricName("http.server.request.duration", "s", "histogram")).toBe("http_server_request_duration_seconds");
    expect(metricName("whippet.jobs.processed", "{job}", "counter")).toBe("whippet_jobs_processed_total");
    expect(metricName("app.size_bytes", "By", "gauge")).toBe("app_size_bytes");
    expect(metricName("9lives", "", "gauge")).toBe("_9lives");
    expect(metricName("a..b", "", "counter")).toBe("a_b_total");
    expect(labelName("http.response.status_code")).toBe("http_response_status_code");
    expect(labelName("1x")).toBe("_1x");
    expect([formatValue(Infinity), formatValue(-Infinity), formatValue(Number.NaN), formatValue(0.5)]).toEqual([
      "+Inf",
      "-Inf",
      "NaN",
      "0.5",
    ]);
    expect(PROMETHEUS_CONTENT_TYPE).toBe("text/plain; version=0.0.4; charset=utf-8");
  });

  test("writes HELP and TYPE once per family, escaped labels and cumulative buckets", async () => {
    counter("app.hits", { description: "Hits with \\ and\nnewline" }).add(2, { path: 'a"b\\c\nd', ok: true });
    histogram("app.took", { unit: "s", bounds: [0.1, 1] }).record(0.5, { route: "/" });
    upDownCounter("app.open").add(1, { list: ["a", "b"] });
    const metrics = await collectMetrics();
    const text = prometheusText([
      { labels: { worker: "0" }, metrics },
      { labels: { worker: "1" }, metrics },
    ]);
    expect(text).toBe(
      [
        "# HELP app_hits_total Hits with \\\\ and\\nnewline",
        "# TYPE app_hits_total counter",
        'app_hits_total{worker="0",path="a\\"b\\\\c\\nd",ok="true"} 2',
        'app_hits_total{worker="1",path="a\\"b\\\\c\\nd",ok="true"} 2',
        "# TYPE app_took_seconds histogram",
        'app_took_seconds_bucket{worker="0",route="/",le="0.1"} 0',
        'app_took_seconds_bucket{worker="0",route="/",le="1"} 1',
        'app_took_seconds_bucket{worker="0",route="/",le="+Inf"} 1',
        'app_took_seconds_sum{worker="0",route="/"} 0.5',
        'app_took_seconds_count{worker="0",route="/"} 1',
        'app_took_seconds_bucket{worker="1",route="/",le="0.1"} 0',
        'app_took_seconds_bucket{worker="1",route="/",le="1"} 1',
        'app_took_seconds_bucket{worker="1",route="/",le="+Inf"} 1',
        'app_took_seconds_sum{worker="1",route="/"} 0.5',
        'app_took_seconds_count{worker="1",route="/"} 1',
        "# TYPE app_open gauge",
        'app_open{worker="0",list="[\\"a\\",\\"b\\"]"} 1',
        'app_open{worker="1",list="[\\"a\\",\\"b\\"]"} 1',
        "",
      ].join("\n"),
    );
    expect(prometheusText([])).toBe("");
  });
});

describe("OTLP JSON", () => {
  test("values: strings, booleans, 64-bit integers as strings, doubles and arrays", () => {
    expect(keyValues({ s: "x", b: true, i: 200, d: 0.5, a: [1, 2] })).toEqual([
      { key: "s", value: { stringValue: "x" } },
      { key: "b", value: { boolValue: true } },
      { key: "i", value: { intValue: "200" } },
      { key: "d", value: { doubleValue: 0.5 } },
      { key: "a", value: { arrayValue: { values: [{ intValue: "1" }, { intValue: "2" }] } } },
    ]);
    expect(nanos(1700000000000.5)).toBe("1700000000000500000");
  });

  test("spans: ids in hex, kind and status as numbers, times as nanosecond strings, links and events", () => {
    const span: FinishedSpan = {
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      spanId: "00f067aa0ba902b7",
      parentSpanId: "1111111111111111",
      traceState: "a=1",
      name: "GET /users/:id",
      kind: 2,
      startTime: 1000,
      endTime: 1001.5,
      attributes: { "http.response.status_code": 200 },
      events: [{ name: "exception", time: 1001, attributes: { "exception.type": "Error" } }],
      links: [
        {
          context: { traceId: "a".repeat(32), spanId: "b".repeat(16), sampled: true, traceState: "x=1" },
          attributes: {},
        },
      ],
      status: { code: 2, message: "boom" },
    };
    const body = encodeSpans(
      [span, { ...span, parentSpanId: null, traceState: null, links: [], status: { code: 0 } }],
      {
        "service.name": "shop",
      },
    );
    const [resourceSpans] = body.resourceSpans;
    expect(resourceSpans?.resource.attributes).toEqual([{ key: "service.name", value: { stringValue: "shop" } }]);
    expect(resourceSpans?.scopeSpans[0]?.scope).toEqual({ name: "whippet-lang", version: "0.0.0" });
    const [first, second] = resourceSpans?.scopeSpans[0]?.spans ?? [];
    expect(first).toEqual({
      traceId: span.traceId,
      spanId: span.spanId,
      parentSpanId: "1111111111111111",
      traceState: "a=1",
      flags: 1,
      name: "GET /users/:id",
      kind: 2,
      startTimeUnixNano: "1000000000",
      endTimeUnixNano: "1001500000",
      attributes: [{ key: "http.response.status_code", value: { intValue: "200" } }],
      events: [
        {
          timeUnixNano: "1001000000",
          name: "exception",
          attributes: [{ key: "exception.type", value: { stringValue: "Error" } }],
        },
      ],
      links: [{ traceId: "a".repeat(32), spanId: "b".repeat(16), traceState: "x=1", flags: 1, attributes: [] }],
      status: { code: 2, message: "boom" },
    });
    expect(second).not.toHaveProperty("parentSpanId");
    expect(second).not.toHaveProperty("traceState");
    expect(second?.status).toEqual({ code: 0 });
  });

  test("metrics: cumulative sums, gauges and histograms with string counts", async () => {
    counter("app.c").add(2);
    upDownCounter("app.u").add(0.5);
    gauge("app.g", { unit: "1" }, () => [{ value: 7 }]);
    histogram("app.h", { bounds: [1] }).record(2);
    histogram("app.empty", { bounds: [1] });
    const body = encodeMetrics(await collectMetrics(), { "service.name": "shop" }, 2000);
    const metrics = body.resourceMetrics[0]?.scopeMetrics[0]?.metrics ?? [];
    expect(metrics[0]).toMatchObject({
      name: "app.c",
      sum: { aggregationTemporality: 2, isMonotonic: true, dataPoints: [{ asInt: "2", timeUnixNano: "2000000000" }] },
    });
    expect(metrics[1]).toMatchObject({ sum: { isMonotonic: false, dataPoints: [{ asDouble: 0.5 }] } });
    expect(metrics[2]).toMatchObject({ unit: "1", gauge: { dataPoints: [{ asInt: "7" }] } });
    expect(metrics[3]).toMatchObject({
      histogram: {
        aggregationTemporality: 2,
        dataPoints: [{ count: "1", sum: 2, bucketCounts: ["0", "1"], explicitBounds: [1], min: 2, max: 2 }],
      },
    });
    expect(metrics[4]).toMatchObject({ histogram: { dataPoints: [] } });
  });
});
