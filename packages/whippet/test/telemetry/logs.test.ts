/**
 * The OpenTelemetry logs signal (decision 0761): records become OTLP log records with severity, body, redacted
 * attributes and the trace of the code that logged; the logger's tap; the `logs`, `protocol` and `compression`
 * options and their environment variables (decision 0760); and the runtime exporting log records.
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { gunzipSync } from "node:zlib";
import { createLogger, setLogTap, type LogRecord } from "../../src/log/logger";
import { telemetryConfig } from "../../src/telemetry/config";
import { anyValue, encodeLogs, exportedLog, SEVERITY } from "../../src/telemetry/logs";
import { readFields } from "../../src/telemetry/protobuf";
import { startTelemetry, stopTelemetry } from "../../src/telemetry/runtime";
import { runInSpan, startSpan } from "../../src/telemetry/tracer";

const TRACE = "4bf92f3577b34da6a3ce929d0e0e4736";
const SPAN = "00f067aa0ba902b7";
const record = (fields: Record<string, unknown>, extra: Partial<LogRecord> = {}): LogRecord => ({
  time: "2026-12-31T10:00:00.000Z",
  level: "info",
  message: "signed in",
  fields,
  ...extra,
});

afterEach(async () => {
  setLogTap(null);
  await stopTelemetry();
});

describe("log records as OTLP", () => {
  test("values of any JSON shape", () => {
    expect(anyValue("a")).toEqual({ stringValue: "a" });
    expect(anyValue(true)).toEqual({ boolValue: true });
    expect(anyValue(7)).toEqual({ intValue: "7" });
    expect(anyValue(0.5)).toEqual({ doubleValue: 0.5 });
    expect(anyValue(10n)).toEqual({ stringValue: "10" });
    expect(anyValue(null)).toEqual({});
    expect(anyValue(undefined)).toEqual({});
    expect(anyValue(() => 1)).toEqual({});
    expect(anyValue([1, { a: "b" }])).toEqual({
      arrayValue: {
        values: [{ intValue: "1" }, { kvlistValue: { values: [{ key: "a", value: { stringValue: "b" } }] } }],
      },
    });
    // Deep nesting is cut, so a pathological value cannot blow the stack.
    let deep: unknown = "bottom";
    for (let index = 0; index < 20; index++) deep = { deep };
    expect(JSON.stringify(anyValue(deep))).toContain('"[nested]"');
  });

  test("ids bound by ctx.log win; the request id and errors become attributes", () => {
    const item = exportedLog(
      record(
        { traceId: TRACE, spanId: SPAN, userId: 7, error: { name: "TypeError", message: "bad", stack: "at x" } },
        { requestId: "r-1" },
      ),
      undefined,
      123,
    );
    expect(item).toEqual({
      time: Date.parse("2026-12-31T10:00:00.000Z"),
      observed: 123,
      level: "info",
      message: "signed in",
      attributes: {
        userId: 7,
        "whippet.request_id": "r-1",
        "exception.type": "TypeError",
        "exception.message": "bad",
        "exception.stacktrace": "at x",
      },
      traceId: TRACE,
      spanId: SPAN,
      sampled: true,
    });
  });

  test("the current span when nothing is bound; nothing without one", () => {
    const active = { traceId: TRACE, spanId: SPAN, sampled: false, traceState: null };
    expect(exportedLog(record({ error: "plain text" }), active)).toMatchObject({
      traceId: TRACE,
      spanId: SPAN,
      sampled: false,
      attributes: { error: "plain text" },
    });
    // A bound trace that is the active one takes its sampled flag.
    expect(exportedLog(record({ traceId: TRACE, spanId: SPAN }), active).sampled).toBe(false);
    // Malformed bound ids are ignored.
    expect(exportedLog(record({ traceId: "nope", spanId: SPAN }), undefined)).toMatchObject({
      traceId: null,
      spanId: null,
    });
    expect(exportedLog(record({}, { time: "not a time" }), undefined, 9).time).toBe(9);
  });

  test("the OTLP/JSON body", () => {
    const item = exportedLog(record({ order: { id: 7 } }), undefined, 0);
    const body = encodeLogs([item, { ...item, level: "warn", traceId: TRACE, spanId: SPAN, sampled: false }], {
      "service.name": "shop",
    });
    const records = body.resourceLogs[0]?.scopeLogs[0]?.logRecords ?? [];
    expect(records[0]).toEqual({
      timeUnixNano: "1798711200000000000",
      observedTimeUnixNano: "0",
      severityNumber: 9,
      severityText: "INFO",
      body: { stringValue: "signed in" },
      attributes: [{ key: "order", value: { kvlistValue: { values: [{ key: "id", value: { intValue: "7" } }] } } }],
    });
    expect(records[1]).toMatchObject({ severityNumber: SEVERITY.warn, traceId: TRACE, spanId: SPAN, flags: 0 });
    expect(body.resourceLogs[0]?.resource.attributes).toEqual([
      { key: "service.name", value: { stringValue: "shop" } },
    ]);
  });
});

describe("the logger's tap", () => {
  test("sees records from its level up, redacted, whatever the channels' levels", () => {
    const seen: LogRecord[] = [];
    const lines: LogRecord[] = [];
    const logger = createLogger({ channels: { memory: { level: "error", write: (line) => void lines.push(line) } } });
    setLogTap({ level: "info", write: (line) => void seen.push(line) });
    logger.debug("too low");
    logger.info("kept", { password: "hunter2" });
    expect(lines).toEqual([]);
    expect(seen.map((line) => line.message)).toEqual(["kept"]);
    expect(seen[0]?.fields).toEqual({ password: "[redacted]" });
    setLogTap(null);
    logger.info("after");
    expect(seen).toHaveLength(1);
  });

  test("a failing tap is reported and does not stop the channels", () => {
    const errors = spyOn(console, "error").mockImplementation(() => undefined);
    const lines: LogRecord[] = [];
    const logger = createLogger({ channels: { memory: { level: "debug", write: (line) => void lines.push(line) } } });
    setLogTap({
      level: "debug",
      write: () => {
        throw new Error("down");
      },
    });
    logger.warn("still written");
    expect(lines).toHaveLength(1);
    expect(errors).toHaveBeenCalledTimes(1);
    errors.mockRestore();
  });
});

describe("options", () => {
  test("logs follow the exporter, the option and OTEL_LOGS_EXPORTER", () => {
    expect(telemetryConfig(true, {})?.logs).toBe(true);
    expect(telemetryConfig({ logs: false }, {})?.logs).toBe(false);
    expect(telemetryConfig({ exporter: "console" }, {})?.logs).toBe(false);
    expect(telemetryConfig(true, { OTEL_LOGS_EXPORTER: "none" })?.logs).toBe(false);
  });

  test("protocol and compression from the config, per signal from the environment", () => {
    const config = telemetryConfig(
      { protocol: "http/protobuf", compression: "gzip" },
      {
        OTEL_EXPORTER_OTLP_METRICS_PROTOCOL: "http/json",
        OTEL_EXPORTER_OTLP_LOGS_COMPRESSION: "none",
        OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: "http://logs:4318/custom",
        OTEL_EXPORTER_OTLP_LOGS_HEADERS: "only=logs",
      },
    );
    expect(config?.signals.traces).toMatchObject({ protocol: "http/protobuf", compression: "gzip" });
    expect(config?.signals.metrics).toMatchObject({ protocol: "http/json", compression: "gzip" });
    expect(config?.signals.logs).toEqual({
      url: "http://logs:4318/custom",
      headers: { only: "logs" },
      protocol: "http/protobuf",
      compression: "none",
    });
    expect(telemetryConfig(true, { OTEL_EXPORTER_OTLP_COMPRESSION: "GZIP" })?.signals.traces.compression).toBe("gzip");
  });

  test("gRPC and unknown values in the environment are warned about once", () => {
    const grpc = telemetryConfig(true, { OTEL_EXPORTER_OTLP_PROTOCOL: "grpc" });
    expect(grpc?.warnings).toHaveLength(1);
    expect(grpc?.warnings[0]).toContain('"grpc"');
    expect(grpc?.signals.traces.protocol).toBe("http/json");
    const odd = telemetryConfig(true, { OTEL_EXPORTER_OTLP_PROTOCOL: "thrift", OTEL_EXPORTER_OTLP_COMPRESSION: "br" });
    expect(odd?.warnings).toEqual([
      expect.stringContaining('"thrift" is unknown'),
      expect.stringContaining('"br" is unknown'),
    ]);
  });

  test.each([
    [{ protocol: "grpc" }, 'whippet: telemetry.protocol: "grpc" is not a protocol.'],
    [{ compression: "br" }, 'whippet: telemetry.compression: "br" is not a compression.'],
    [{ logs: "yes" }, "whippet: telemetry.logs: must be true or false."],
  ])("refuses %j", (option, message) => {
    // Deliberately wrong values, as a JavaScript config could pass them.
    expect(() => telemetryConfig(option as never, {})).toThrow(message);
  });
});

describe("the runtime", () => {
  test("exports log records over protobuf with gzip, in the current span's trace", async () => {
    const sent: { url: string; init: RequestInit }[] = [];
    const config = telemetryConfig({ protocol: "http/protobuf", compression: "gzip", metrics: false }, {});
    const runtime = startTelemetry(config, {
      warn: () => undefined,
      info: () => undefined,
      logLevel: "info",
      fetch: (url, init) => {
        sent.push({ url, init });
        return Promise.resolve(new Response(null, { status: 200 }));
      },
    });
    const logger = createLogger({ channels: {} });
    const span = startSpan("work");
    runInSpan(span, () => {
      logger.info("inside");
    });
    logger.debug("below the level");
    span?.end();
    await runtime?.flush();
    const logs = sent.find((entry) => entry.url.endsWith("/v1/logs"));
    const headers = new Headers(logs?.init.headers);
    expect(headers.get("content-type")).toBe("application/x-protobuf");
    expect(headers.get("content-encoding")).toBe("gzip");
    const body = new Uint8Array(gunzipSync(logs?.init.body as Uint8Array));
    const descend = (bytes: Uint8Array, number: number): Uint8Array => {
      const found = readFields(bytes).filter((field) => field.number === number);
      expect(found).toHaveLength(1);
      return found[0]?.value as Uint8Array;
    };
    const logRecord = descend(descend(descend(body, 1), 2), 2);
    const traceId = readFields(logRecord).find((field) => field.number === 9)?.value as Uint8Array;
    expect(Buffer.from(traceId).toString("hex")).toBe(span?.context.traceId ?? "missing");
    await runtime?.stop();
    // Stopped: the tap is gone.
    sent.length = 0;
    logger.info("after");
    await Bun.sleep(1);
    expect(sent).toHaveLength(0);
  });

  test("no tap without OTLP logs", async () => {
    const runtime = startTelemetry(telemetryConfig({ exporter: "console", metrics: false }, {}), {
      warn: () => undefined,
      info: () => undefined,
    });
    const seen: LogRecord[] = [];
    const logger = createLogger({ channels: { memory: { level: "debug", write: (line) => void seen.push(line) } } });
    logger.info("only the channel");
    expect(seen).toHaveLength(1);
    await runtime?.stop();
  });
});
