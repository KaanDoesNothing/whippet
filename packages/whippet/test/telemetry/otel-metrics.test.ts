/**
 * Metrics made through `@opentelemetry/api` (decisions 0855 and 0856), with the real API package: every kind of
 * instrument becomes a Whippet metric under the library's scope, read by the OTLP export (JSON and protobuf, one
 * `scopeMetrics` entry per scope) and the Prometheus text format.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { metrics, ValueType, type MeterProvider, type ObservableResult } from "@opentelemetry/api";
import * as api from "@opentelemetry/api";
import { collectMetrics, counter, resetMetrics, type MetricSnapshot } from "../../src/telemetry/metrics";
import { bucketsOf, createMeterBridge, measured, SDK_BUCKETS } from "../../src/telemetry/otel-metrics";
import { GLOBAL_KEY, registerOtelApi } from "../../src/telemetry/otel-register";
import { encodeMetrics } from "../../src/telemetry/otlp";
import { METRICS_REQUEST } from "../../src/telemetry/otlp-proto";
import { encodeMessage, readFields } from "../../src/telemetry/protobuf";
import { metricName, prometheusText } from "../../src/telemetry/prometheus";

const warnings: string[] = [];
let unregister: (() => void) | null = null;

beforeAll(async () => {
  resetMetrics();
  unregister = await registerOtelApi({ warn: (message) => void warnings.push(message) });
});

afterAll(() => {
  unregister?.();
  resetMetrics();
});

beforeEach(() => {
  resetMetrics();
  warnings.length = 0;
});

// A new library name per test: instruments live as long as the process, as a library's would.
let libraries = 0;
const meter = () => metrics.getMeter(`lib-${String((libraries += 1))}`, "2.0.0");
const scopeOf = (found: MetricSnapshot | undefined) => found?.scope;
const named = (all: readonly MetricSnapshot[], name: string) => all.find((metric) => metric.name === name);
const values = (found: MetricSnapshot | undefined) =>
  (found?.points ?? []).map((point) => ("value" in point ? [point.attributes, point.value] : point));

describe("the structural types", () => {
  test("match the real package", () => {
    const provider: MeterProvider = createMeterBridge().provider;
    expect(typeof provider.getMeter).toBe("function");
  });
});

describe("synchronous instruments", () => {
  test("counter, up-down counter, histogram and gauge, under the library's scope", async () => {
    const shop = metrics.getMeter("shop-lib", "2.0.0");
    const placed = shop.createCounter("orders.placed", { description: "Orders placed", unit: "{order}" });
    placed.add(2, { "app.plan": "free" });
    placed.add(1, { "app.plan": "free" });
    placed.add(-5, { "app.plan": "free" }); // Dropped: a counter only goes up.
    placed.add(1, { "app.plan": "pro", "app.dropped": undefined });
    const open = shop.createUpDownCounter("carts.open");
    open.add(3);
    open.add(-1);
    const took = shop.createHistogram("checkout.duration", {
      unit: "ms",
      advice: { explicitBucketBoundaries: [100, 10, Infinity, 10] },
    });
    took.record(5);
    took.record(50);
    took.record(500);
    took.record(-1); // Dropped, as the SDK drops negative histogram values.
    const temperature = shop.createGauge("oven.temperature", { unit: "Cel" });
    temperature.record(180);
    temperature.record(200);

    const all = await collectMetrics();
    expect(scopeOf(named(all, "orders.placed"))).toEqual({ name: "shop-lib", version: "2.0.0" });
    expect(named(all, "orders.placed")?.kind).toBe("counter");
    expect(named(all, "orders.placed")?.description).toBe("Orders placed");
    expect(values(named(all, "orders.placed"))).toEqual([
      [{ "app.plan": "free" }, 3],
      [{ "app.plan": "pro" }, 1],
    ]);
    expect(values(named(all, "carts.open"))).toEqual([[{}, 2]]);
    const histogram = named(all, "checkout.duration");
    expect(histogram?.bounds).toEqual([10, 100]);
    expect(histogram?.points).toEqual([{ attributes: {}, count: 3, sum: 555, min: 5, max: 500, buckets: [1, 1, 1] }]);
    expect(named(all, "oven.temperature")?.kind).toBe("gauge");
    expect(values(named(all, "oven.temperature"))).toEqual([[{}, 200]]);
  });

  test("an integer instrument truncates; NaN and infinities are dropped", async () => {
    const items = meter().createCounter("items", { valueType: ValueType.INT });
    items.add(2.9);
    items.add(Number.NaN);
    items.add(Infinity);
    expect(values(named(await collectMetrics(), "items"))).toEqual([[{}, 2]]);
  });

  test("a histogram without advice gets the SDK's buckets", async () => {
    meter().createHistogram("plain").record(7);
    expect(named(await collectMetrics(), "plain")?.bounds).toEqual(SDK_BUCKETS);
  });

  test("the same name and kind is the same instrument; another kind warns and records nothing", async () => {
    const library = meter();
    const first = library.createCounter("hits");
    expect(library.createCounter("HITS")).toBe(first);
    const clash = library.createHistogram("hits");
    clash.record(1);
    expect(warnings[0]).toContain("already has an instrument hits of another kind");
    expect(warnings[0]).toStartWith("whippet: telemetry.otelApi:");
    library.createGauge("hits").record(1);
    library.createUpDownCounter("hits").add(1);
    library.createObservableGauge("hits").addCallback((result) => {
      result.observe(1);
    });
    library.createObservableCounter("hits").removeCallback(() => undefined);
    library.createObservableUpDownCounter("hits").addCallback(() => undefined);
    first.add(1);
    const all = (await collectMetrics()).filter((metric) => metric.name === "hits");
    expect(all.map((metric) => metric.kind)).toEqual(["counter"]);
  });

  test("an empty meter name is `unknown`; meters are kept per name and version", () => {
    expect(metrics.getMeter("")).toBe(metrics.getMeter("unknown"));
    expect(metrics.getMeter("a", "1")).not.toBe(metrics.getMeter("a", "2"));
  });

  test("instruments keep working after the totals are reset", async () => {
    const kept = meter().createCounter("kept");
    kept.add(1);
    resetMetrics();
    kept.add(4);
    expect(values(named(await collectMetrics(), "kept"))).toEqual([[{}, 4]]);
  });
});

describe("observable instruments", () => {
  test("callbacks are read at every collection", async () => {
    const library = meter();
    let depth = 3;
    const queue = library.createObservableGauge("queue.depth", { unit: "{job}" });
    const read = (result: ObservableResult) => {
      result.observe(depth, { "app.queue": "mail" });
      result.observe(Number.NaN); // Dropped.
    };
    queue.addCallback(read);
    const served = library.createObservableCounter("requests.served");
    served.addCallback(async (result) => {
      await Bun.sleep(1);
      result.observe(10);
      result.observe(12); // The last observation of an attribute set wins.
    });
    const pool = library.createObservableUpDownCounter("pool.size", { valueType: ValueType.INT });
    pool.addCallback((result) => {
      result.observe(4.7);
    });
    library.createObservableGauge("broken").addCallback(() => {
      throw new Error("read failed");
    });

    let all = await collectMetrics();
    expect(values(named(all, "queue.depth"))).toEqual([[{ "app.queue": "mail" }, 3]]);
    expect(named(all, "requests.served")?.kind).toBe("counter");
    expect(values(named(all, "requests.served"))).toEqual([[{}, 12]]);
    expect(named(all, "pool.size")?.kind).toBe("updown");
    expect(values(named(all, "pool.size"))).toEqual([[{}, 4]]);
    expect(values(named(all, "broken"))).toEqual([]);

    depth = 5;
    all = await collectMetrics();
    expect(values(named(all, "queue.depth"))).toEqual([[{ "app.queue": "mail" }, 5]]);
    queue.removeCallback(read);
    expect(values(named(await collectMetrics(), "queue.depth"))).toEqual([]);
  });

  test("a batch callback runs once per collection, for the observables it was given", async () => {
    const library = meter();
    const waiting = library.createObservableGauge("jobs.waiting");
    const running = library.createObservableGauge("jobs.running");
    const other = library.createObservableGauge("jobs.other");
    let calls = 0;
    const batch = (result: api.BatchObservableResult) => {
      calls += 1;
      result.observe(waiting, 7);
      result.observe(running, 2, { "app.pool": "a" });
      result.observe(other, 1); // Not given to this callback: dropped.
    };
    library.addBatchObservableCallback(batch, [waiting, running]);
    const all = await collectMetrics();
    expect(calls).toBe(1);
    expect(values(named(all, "jobs.waiting"))).toEqual([[{}, 7]]);
    expect(values(named(all, "jobs.running"))).toEqual([[{ "app.pool": "a" }, 2]]);
    expect(values(named(all, "jobs.other"))).toEqual([]);

    library.removeBatchObservableCallback(batch, [waiting]);
    const after = await collectMetrics();
    expect(values(named(after, "jobs.waiting"))).toEqual([]);
    expect(values(named(after, "jobs.running"))).toEqual([[{ "app.pool": "a" }, 2]]);
    library.removeBatchObservableCallback(batch, [running]);
    library.removeBatchObservableCallback(batch, [running]); // Already gone: nothing happens.
    expect(values(named(await collectMetrics(), "jobs.running"))).toEqual([]);
    expect(calls).toBe(2);
  });
});

describe("export", () => {
  test("OTLP/JSON and protobuf: one scopeMetrics entry per scope, Whippet's first", async () => {
    counter("app.signups").add(1);
    metrics.getMeter("shop-lib", "2.0.0").createCounter("orders.placed").add(2);
    metrics.getMeter("mail-lib").createHistogram("send.duration", { unit: "s" }).record(0.2);
    const body = encodeMetrics(await collectMetrics(), { "service.name": "shop" }, 1_700_000_000_000);
    const scopes = body.resourceMetrics[0]?.scopeMetrics ?? [];
    expect(scopes.map((entry) => entry.scope)).toEqual([
      { name: "whippet-lang", version: "0.0.0" },
      { name: "shop-lib", version: "2.0.0" },
      { name: "mail-lib" },
    ]);
    expect(scopes[1]?.metrics[0]).toMatchObject({
      name: "orders.placed",
      sum: { isMonotonic: true, aggregationTemporality: 2, dataPoints: [{ asInt: "2" }] },
    });
    expect(scopes[2]?.metrics[0]).toMatchObject({ name: "send.duration", unit: "s", histogram: {} });

    // ExportMetricsServiceRequest: resourceMetrics = 1 { scopeMetrics = 2 { scope = 1 { name = 1, version = 2 } } }.
    const bytes = encodeMessage(METRICS_REQUEST, body);
    const resource = readFields(bytes)[0]?.value;
    if (!(resource instanceof Uint8Array)) throw new Error("no resourceMetrics");
    const names = readFields(resource)
      .filter((field) => field.number === 2)
      .map((field) => {
        if (!(field.value instanceof Uint8Array)) throw new Error("not a message");
        const scope = readFields(field.value).find((inner) => inner.number === 1)?.value;
        if (!(scope instanceof Uint8Array)) throw new Error("no scope");
        return readFields(scope).map((inner) =>
          inner.value instanceof Uint8Array ? Buffer.from(inner.value).toString() : inner.value,
        );
      });
    expect(names).toEqual([["whippet-lang", "0.0.0"], ["shop-lib", "2.0.0"], ["mail-lib"]]);
  });

  test("Prometheus: names, units and the scope as labels", async () => {
    const shop = metrics.getMeter("shop-lib", "2.0.0");
    shop.createCounter("orders.refunded", { description: "Orders\nrefunded" }).add(2, { "app.plan": 'pro "x"' });
    shop.createHistogram("checkout.duration", { unit: "ms", advice: { explicitBucketBoundaries: [10] } }).record(5);
    metrics
      .getMeter("mail-lib")
      .createObservableGauge("cpu.load", { unit: "1" })
      .addCallback((r) => {
        r.observe(0.5);
      });
    const text = prometheusText([{ labels: {}, metrics: await collectMetrics() }]);
    expect(text).toContain("# HELP orders_refunded_total Orders\\nrefunded\n# TYPE orders_refunded_total counter\n");
    expect(text).toContain(
      'orders_refunded_total{app_plan="pro \\"x\\"",otel_scope_name="shop-lib",otel_scope_version="2.0.0"} 2\n',
    );
    expect(text).toContain(
      'checkout_duration_milliseconds_bucket{otel_scope_name="shop-lib",otel_scope_version="2.0.0",le="10"} 1\n',
    );
    expect(text).toContain(
      'checkout_duration_milliseconds_count{otel_scope_name="shop-lib",otel_scope_version="2.0.0"} 1',
    );
    expect(text).toContain('# TYPE cpu_load_ratio gauge\ncpu_load_ratio{otel_scope_name="mail-lib"} 0.5\n');
  });

  test("Prometheus names of units", () => {
    expect(metricName("net.throughput", "By/s", "gauge")).toBe("net_throughput_bytes_per_second");
    expect(metricName("db.rows", "{row}/min", "counter")).toBe("db_rows_per_minute_total");
    expect(metricName("disk.free", "GiBy", "updown")).toBe("disk_free_gibibytes");
    expect(metricName("battery", "1", "updown")).toBe("battery");
    expect(metricName("battery", "1", "gauge")).toBe("battery_ratio");
    expect(metricName("odd", "widgets", "gauge")).toBe("odd_widgets");
    expect(metricName("load", "%", "gauge")).toBe("load_percent");
    expect(metricName("uptime", "s", "counter")).toBe("uptime_seconds_total");
  });
});

describe("helpers", () => {
  test("bucketsOf and measured", () => {
    expect(bucketsOf(undefined)).toBe(SDK_BUCKETS);
    expect(bucketsOf({ advice: {} })).toBe(SDK_BUCKETS);
    expect(bucketsOf({ advice: { explicitBucketBoundaries: [] } })).toEqual([]);
    expect(measured("3", undefined)).toBeNull();
    expect(measured(-2.5, { valueType: ValueType.INT })).toBe(-2);
    expect(measured(2.5, { valueType: ValueType.DOUBLE })).toBe(2.5);
  });
});

describe("registration", () => {
  test("a meter provider an SDK registered: a warning, nothing taken over", async () => {
    unregister?.();
    const sdk = createMeterBridge();
    expect(metrics.setGlobalMeterProvider(sdk.provider)).toBe(true);
    try {
      const result = await registerOtelApi({ warn: (message) => void warnings.push(message) });
      expect(result).toBeNull();
      expect(warnings[0]).toContain("already registered the global metrics in this process");
      expect(metrics.getMeterProvider()).toBe(sdk.provider);
    } finally {
      metrics.disable();
      unregister = await registerOtelApi({ warn: (message) => void warnings.push(message) });
    }
  });

  test("once unregistered, instruments a library kept record nothing", async () => {
    const kept = meter();
    const hits = kept.createCounter("after.stop");
    const observed = kept.createObservableGauge("observed.after.stop");
    observed.addCallback((result) => {
      result.observe(1);
    });
    unregister?.();
    try {
      hits.add(1);
      const all = await collectMetrics();
      expect(values(named(all, "after.stop"))).toEqual([]);
      expect(values(named(all, "observed.after.stop"))).toEqual([]);
      expect(Reflect.get(Reflect.get(globalThis, GLOBAL_KEY) as object, "metrics")).toBeUndefined();
    } finally {
      unregister = await registerOtelApi({ warn: (message) => void warnings.push(message) });
    }
    hits.add(1);
    expect(values(named(await collectMetrics(), "after.stop"))).toEqual([[{}, 1]]);
  });
});
