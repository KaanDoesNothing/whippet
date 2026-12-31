/**
 * OTLP/HTTP protobuf (decision 0760): the wire format checked byte for byte against encodings worked out by hand from
 * the opentelemetry-proto field numbers, and a decode round trip of spans, metrics and log records with a
 * minimal schema-less reader; the exporter sends `application/x-protobuf`, gzips when asked, and reads a protobuf
 * partial success.
 */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { gunzipSync } from "node:zlib";
import { batchExporter } from "../../src/telemetry/exporter";
import { encodeLogs, type ExportedLog } from "../../src/telemetry/logs";
import { encodeMetrics, encodeSpans } from "../../src/telemetry/otlp";
import { LOGS_REQUEST, METRICS_REQUEST, TRACES_REQUEST, otlpBody } from "../../src/telemetry/otlp-proto";
import { encodeMessage, hexBytes, partialSuccess, readFields, type WireField } from "../../src/telemetry/protobuf";
import type { MetricSnapshot } from "../../src/telemetry/metrics";
import type { FinishedSpan } from "../../src/telemetry/tracer";

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");
const ascii = (text: string): string => Buffer.from(text).toString("hex");
/** Little-endian 64-bit. */
const le64 = (value: bigint): string => {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(value);
  return buffer.toString("hex");
};
const leDouble = (value: number): string => {
  const buffer = Buffer.alloc(8);
  buffer.writeDoubleLE(value);
  return buffer.toString("hex");
};

/** The fields of a message by number; length-delimited ones stay bytes for the next level. */
function fields(bytes: Uint8Array): Map<number, WireField["value"][]> {
  const out = new Map<number, WireField["value"][]>();
  for (const field of readFields(bytes)) out.set(field.number, [...(out.get(field.number) ?? []), field.value]);
  return out;
}
const one = (bytes: Uint8Array, number: number): WireField["value"] => {
  const found = fields(bytes).get(number)?.[0];
  if (found === undefined) throw new Error(`field ${String(number)} missing`);
  return found;
};
const sub = (bytes: Uint8Array, ...path: number[]): Uint8Array => {
  let at = bytes;
  for (const number of path) {
    const value = one(at, number);
    if (!(value instanceof Uint8Array)) throw new Error(`field ${String(number)} is not a message`);
    at = value;
  }
  return at;
};
const text = (value: WireField["value"]): string => (value instanceof Uint8Array ? Buffer.from(value).toString() : "");
const double = (value: WireField["value"]): number => {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(typeof value === "bigint" ? value : 0n);
  return buffer.readDoubleLE();
};

const SPAN: FinishedSpan = {
  traceId: "0102030405060708090a0b0c0d0e0f10",
  spanId: "0102030405060708",
  parentSpanId: null,
  traceState: null,
  name: "GET",
  kind: 2,
  startTime: 1,
  endTime: 2,
  attributes: {},
  events: [],
  links: [],
  status: { code: 0 },
};

describe("wire format, checked by hand", () => {
  test("scalars: varints, signed 64-bit, doubles, empty strings in a oneof", () => {
    const anyValue = TRACES_REQUEST; // Any message works for an empty object.
    expect(hex(encodeMessage(anyValue, {}))).toBe("");
    // Status { message = 2 (string), code = 3 (enum) }: 0x12 len "x", 0x18 2.
    const status = encodeSpans([{ ...SPAN, status: { code: 2, message: "x" } }], {});
    expect(hex(encodeMessage(TRACES_REQUEST, status))).toContain("7a05" + "1201" + ascii("x") + "1802");
    // KeyValue { key = 1, value = 2 { int_value = 3 } }: 300 is the varint ac 02.
    const kv = (value: string | number | boolean) =>
      hex(encodeMessage(TRACES_REQUEST, encodeSpans([{ ...SPAN, attributes: { k: value } }], {})));
    expect(kv(300)).toContain("4a08" + "0a01" + ascii("k") + "1203" + "18ac02");
    // -1 as int64 is ten bytes: nine 0xff and 0x01.
    expect(kv(-1)).toContain("4a10" + "0a01" + ascii("k") + "120b" + "18" + "ff".repeat(9) + "01");
    // double_value = 4 is wire type 1: 0x21 and eight little-endian bytes.
    expect(kv(1.5)).toContain("4a0e" + "0a01" + ascii("k") + "1209" + "21" + leDouble(1.5));
    // A oneof member is written even when empty or false.
    expect(kv("")).toContain("4a07" + "0a01" + ascii("k") + "1202" + "0a00");
    expect(kv(false)).toContain("4a07" + "0a01" + ascii("k") + "1202" + "1000");
  });

  test("ExportTraceServiceRequest with one span, byte for byte", () => {
    const span =
      "0a10" +
      "0102030405060708090a0b0c0d0e0f10" + // trace_id = 1
      "1208" +
      "0102030405060708" + // span_id = 2
      "2a03" +
      ascii("GET") + // name = 5
      "3002" + // kind = 6 (SERVER)
      "39" +
      le64(1_000_000n) + // start_time_unix_nano = 7 (fixed64): 1 ms
      "41" +
      le64(2_000_000n) + // end_time_unix_nano = 8
      "7a00" + // status = 15, empty (code UNSET)
      "8501" +
      "01000000"; // flags = 16 (fixed32): sampled
    expect(span.length / 2).toBe(61);
    const scope = "0a0c" + ascii("whippet-lang") + "1205" + ascii("0.0.0");
    const scopeSpans = "0a15" + scope + "123d" + span;
    const resourceSpans = "0a00" + "1256" + scopeSpans; // an empty resource, then scope_spans = 2
    const expected = "0a5a" + resourceSpans;
    expect(hex(encodeMessage(TRACES_REQUEST, encodeSpans([SPAN], {})))).toBe(expected);
  });

  test("a monotonic sum with one integer point, byte for byte", () => {
    const metric: MetricSnapshot = { name: "c", description: "", unit: "", kind: "counter", start: 1, points: [] };
    const body = encodeMetrics([{ ...metric, points: [{ attributes: {}, value: 3 }] }], {}, 2);
    const point =
      "11" +
      le64(1_000_000n) + // start_time_unix_nano = 2
      "19" +
      le64(2_000_000n) + // time_unix_nano = 3
      "31" +
      le64(3n); // as_int = 6 (sfixed64)
    const sum = "0a1b" + point + "1002" + "1801"; // data_points, CUMULATIVE, is_monotonic
    const metricBytes = "0a01" + ascii("c") + "3a21" + sum; // name = 1, sum = 7
    const scope = "0a0c" + ascii("whippet-lang") + "1205" + ascii("0.0.0");
    const scopeMetrics = "0a15" + scope + "1226" + metricBytes;
    expect(hex(encodeMessage(METRICS_REQUEST, body))).toBe("0a43" + "0a00" + "123f" + scopeMetrics);
  });

  test("a log record, byte for byte", () => {
    const item: ExportedLog = {
      time: 1,
      observed: 2,
      level: "warn",
      message: "hi",
      attributes: {},
      traceId: "0102030405060708090a0b0c0d0e0f10",
      spanId: "0102030405060708",
      sampled: true,
    };
    const record =
      "09" +
      le64(1_000_000n) + // time_unix_nano = 1
      "100d" + // severity_number = 2: WARN (13)
      "1a04" +
      ascii("WARN") + // severity_text = 3
      "2a04" +
      "0a02" +
      ascii("hi") + // body = 5 { string_value = 1 }
      "4501000000" + // flags = 8 (fixed32)
      "4a10" +
      "0102030405060708090a0b0c0d0e0f10" + // trace_id = 9
      "5208" +
      "0102030405060708" + // span_id = 10
      "59" +
      le64(2_000_000n); // observed_time_unix_nano = 11
    const length = (record.length / 2).toString(16);
    const scope = "0a0c" + ascii("whippet-lang") + "1205" + ascii("0.0.0");
    const scopeLogs = "0a15" + scope + "12" + length + record;
    const resourceLogs = "0a00" + "12" + (scopeLogs.length / 2).toString(16) + scopeLogs;
    expect(hex(encodeMessage(LOGS_REQUEST, encodeLogs([item], {})))).toBe(
      "0a" + (resourceLogs.length / 2).toString(16) + resourceLogs,
    );
  });

  test("hexBytes and otlpBody", () => {
    expect([...hexBytes("00ff10")]).toEqual([0, 255, 16]);
    expect(otlpBody("http/json", TRACES_REQUEST, { a: 1 })).toEqual({
      body: '{"a":1}',
      contentType: "application/json",
    });
    expect(otlpBody("http/protobuf", TRACES_REQUEST, {}).contentType).toBe("application/x-protobuf");
  });
});

describe("decode round trip", () => {
  test("a span with every field Whippet fills", () => {
    const full: FinishedSpan = {
      ...SPAN,
      parentSpanId: "1112131415161718",
      traceState: "vendor=1",
      attributes: { "http.route": "/users/:id", list: ["a", "b"], ok: true, big: 2 ** 40 },
      events: [{ name: "exception", time: 1.5, attributes: { "exception.type": "Error" } }],
      links: [
        {
          context: { traceId: "2".repeat(32), spanId: "3".repeat(16), sampled: false, traceState: "x=y" },
          attributes: {},
        },
      ],
      status: { code: 2, message: "boom" },
    };
    const bytes = encodeMessage(TRACES_REQUEST, encodeSpans([full], { "service.name": "shop" }));
    const resource = sub(bytes, 1, 1);
    const attribute = sub(resource, 1);
    expect(text(one(attribute, 1))).toBe("service.name");
    expect(text(one(sub(attribute, 2), 1))).toBe("shop");
    const span = sub(bytes, 1, 2, 2);
    expect(hex(sub(span, 4))).toBe("1112131415161718");
    expect(text(one(span, 3))).toBe("vendor=1");
    const attributes = (fields(span).get(9) ?? []).map((value) =>
      value instanceof Uint8Array ? value : new Uint8Array(),
    );
    expect(attributes.map((entry) => text(one(entry, 1)))).toEqual(["http.route", "list", "ok", "big"]);
    const list = sub(attributes[1] ?? new Uint8Array(), 2, 5);
    expect((fields(list).get(1) ?? []).map((value) => text(one(value as Uint8Array, 1)))).toEqual(["a", "b"]);
    expect(one(sub(attributes[2] ?? new Uint8Array(), 2), 2)).toBe(1n);
    expect(one(sub(attributes[3] ?? new Uint8Array(), 2), 3)).toBe(2n ** 40n);
    const event = sub(span, 11);
    expect(one(event, 1)).toBe(1_500_000n);
    expect(text(one(event, 2))).toBe("exception");
    const link = sub(span, 13);
    expect(hex(sub(link, 1))).toBe("2".repeat(32));
    expect(text(one(link, 3))).toBe("x=y");
    expect(fields(link).has(6)).toBe(false); // flags 0 is the default
    const status = sub(span, 15);
    expect(text(one(status, 2))).toBe("boom");
    expect(one(status, 3)).toBe(2n);
  });

  test("gauges, up-down sums and histograms with packed buckets and bounds", () => {
    const snapshots: MetricSnapshot[] = [
      {
        name: "g",
        description: "a gauge",
        unit: "{x}",
        kind: "gauge",
        start: 0,
        points: [{ attributes: {}, value: 0.25 }],
      },
      {
        name: "u",
        description: "",
        unit: "",
        kind: "updown",
        start: 0,
        points: [{ attributes: { m: "GET" }, value: -2 }],
      },
      {
        name: "h",
        description: "",
        unit: "s",
        kind: "histogram",
        bounds: [0.5, 1],
        start: 0,
        points: [{ attributes: {}, count: 3, sum: 2.5, min: 0.1, max: 1.5, buckets: [1, 1, 1] }],
      },
      {
        name: "empty",
        description: "",
        unit: "s",
        kind: "histogram",
        bounds: [1],
        start: 0,
        points: [{ attributes: {}, count: 0, sum: 0, min: Infinity, max: -Infinity, buckets: [0, 0] }],
      },
    ];
    const bytes = encodeMessage(METRICS_REQUEST, encodeMetrics(snapshots, {}, 1000));
    const scope = sub(bytes, 1, 2);
    const metrics = (fields(scope).get(2) ?? []) as Uint8Array[];
    const [gauge, updown, histogram, empty] = metrics.map((metric) => fields(metric));
    expect(text(gauge?.get(2)?.[0] ?? 0n)).toBe("a gauge");
    expect(double(one(sub(gauge?.get(5)?.[0] as Uint8Array, 1), 4))).toBe(0.25);
    const updownSum = updown?.get(7)?.[0] as Uint8Array;
    expect(BigInt.asIntN(64, one(sub(updownSum, 1), 6) as bigint)).toBe(-2n);
    expect(fields(updownSum).has(3)).toBe(false); // not monotonic: false is the default
    const point = sub(histogram?.get(9)?.[0] as Uint8Array, 1);
    expect(one(point, 4)).toBe(3n);
    expect(double(one(point, 5))).toBe(2.5);
    const buckets = one(point, 6) as Uint8Array;
    expect(buckets.length).toBe(24);
    expect(hex(buckets)).toBe(le64(1n) + le64(1n) + le64(1n));
    expect(hex(one(point, 7) as Uint8Array)).toBe(leDouble(0.5) + leDouble(1));
    expect(double(one(point, 11))).toBe(0.1);
    expect(double(one(point, 12))).toBe(1.5);
    // An empty histogram still says its sum (an `optional` field), but has no min or max.
    const emptyPoint = fields(sub(empty?.get(9)?.[0] as Uint8Array, 1));
    expect(emptyPoint.has(5)).toBe(true);
    expect(emptyPoint.has(11)).toBe(false);
  });

  test("log records with nested attributes and no trace", () => {
    const item: ExportedLog = {
      time: 5,
      observed: 6,
      level: "error",
      message: "failed",
      attributes: { order: { id: 7, tags: ["a"] }, missing: null },
      traceId: null,
      spanId: null,
      sampled: false,
    };
    const record = sub(encodeMessage(LOGS_REQUEST, encodeLogs([item], {})), 1, 2, 2);
    expect(one(record, 2)).toBe(17n);
    expect(fields(record).has(9)).toBe(false);
    const order = (fields(record).get(6) ?? [])[0] as Uint8Array;
    const kvlist = sub(order, 2, 6);
    const entries = (fields(kvlist).get(1) ?? []) as Uint8Array[];
    expect(entries.map((entry) => text(one(entry, 1)))).toEqual(["id", "tags"]);
    const missing = (fields(record).get(6) ?? [])[1] as Uint8Array;
    expect(hex(sub(missing, 2))).toBe(""); // null: an empty AnyValue
  });

  test("the reader refuses truncated and unsupported input", () => {
    expect(() => readFields(new Uint8Array([0x0a, 0x05, 0x01]))).toThrow("Truncated");
    expect(() => readFields(new Uint8Array([0x08, 0x80]))).toThrow("varint");
    expect(() => readFields(new Uint8Array([0x0b]))).toThrow("wire type 3");
    expect(readFields(new Uint8Array([0x0d, 1, 0, 0, 0]))).toEqual([{ number: 1, wire: 5, value: 1n }]);
  });

  test("partial success of any signal", () => {
    // partial_success = 1 { rejected = 1: 2, error_message = 2: "too old" }
    const body = Buffer.from("0a0b" + "0802" + "1207" + ascii("too old"), "hex");
    expect(partialSuccess(body)).toEqual({ rejected: 2, message: "too old" });
    expect(partialSuccess(new Uint8Array())).toBeNull();
    expect(partialSuccess(new Uint8Array([0xff]))).toBeNull();
  });
});

describe("protobuf exporter", () => {
  interface Received {
    readonly headers: Headers;
    readonly body: Uint8Array;
  }
  const received: Received[] = [];
  let answer: () => Response = () =>
    new Response(new Uint8Array(), { headers: { "content-type": "application/x-protobuf" } });
  const collector = Bun.serve({
    port: 0,
    async fetch(request) {
      received.push({ headers: request.headers, body: new Uint8Array(await request.arrayBuffer()) });
      return answer();
    },
  });
  afterAll(() => {
    void collector.stop(true);
  });
  beforeEach(() => {
    received.length = 0;
  });
  const warnings: string[] = [];
  const exporter = (compression: "gzip" | "none") =>
    batchExporter<FinishedSpan>({
      url: `${collector.url.origin}/v1/traces`,
      headers: {},
      protocol: "http/protobuf",
      message: TRACES_REQUEST,
      compression,
      encode: (spans) => encodeSpans(spans, {}),
      warn: (message) => warnings.push(message),
    });

  test("sends application/x-protobuf, plain or gzipped", async () => {
    const plain = exporter("none");
    plain.add(SPAN);
    await plain.shutdown();
    const gzipped = exporter("gzip");
    gzipped.add(SPAN);
    await gzipped.shutdown();
    expect(received[0]?.headers.get("content-type")).toBe("application/x-protobuf");
    expect(received[0]?.headers.get("content-encoding")).toBeNull();
    expect(received[1]?.headers.get("content-encoding")).toBe("gzip");
    const unzipped = new Uint8Array(gunzipSync(received[1]?.body ?? new Uint8Array()));
    expect(hex(unzipped)).toBe(hex(received[0]?.body ?? new Uint8Array()));
    expect(text(one(sub(unzipped, 1, 2, 2), 5))).toBe("GET");
  });

  test("a protobuf partial success is warned about", async () => {
    warnings.length = 0;
    answer = () =>
      new Response(Buffer.from("0a0b08021207" + ascii("too old"), "hex"), {
        headers: { "content-type": "application/x-protobuf" },
      });
    const spans = exporter("none");
    spans.add(SPAN);
    await spans.shutdown();
    expect(warnings).toEqual(["whippet telemetry: the collector rejected 2 items: too old"]);
    expect(spans.dropped()).toBe(0);
  });
});
