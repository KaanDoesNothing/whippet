/**
 * Log records emitted through the logs signal of `@opentelemetry/api` (decision 0858), with the real API package:
 * they join Whippet's OTLP log export under the library's scope, with the trace they were emitted in, redacted like
 * `log` records, and only while logs are exported.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { SeverityNumber, logs, trace, type LoggerProvider } from "@opentelemetry/api";
import { secretKeys } from "../../src/log/redact";
import { encodeLogs, type ExportedLog } from "../../src/telemetry/logs";
import { createBridge } from "../../src/telemetry/otel-bridge";
import { createLoggerProvider, levelOf, setApiLogSink } from "../../src/telemetry/otel-logs";
import { registerOtelApi } from "../../src/telemetry/otel-register";
import { LOGS_REQUEST } from "../../src/telemetry/otlp-proto";
import { encodeMessage } from "../../src/telemetry/protobuf";
import { setPipeline } from "../../src/telemetry/tracer";
import { telemetryConfig } from "../../src/telemetry/config";
import { startTelemetry } from "../../src/telemetry/runtime";
import * as api from "@opentelemetry/api";

const written: ExportedLog[] = [];
let unregister: (() => void) | null = null;

beforeAll(async () => {
  setPipeline({ sampleRate: 1, onEnd: () => undefined });
  unregister = await registerOtelApi({ warn: () => undefined });
});

afterAll(() => {
  setApiLogSink(null);
  unregister?.();
  setPipeline(null);
});

beforeEach(() => {
  written.length = 0;
  setApiLogSink({ level: "info", isSecret: secretKeys(), write: (item) => void written.push(item) });
});

describe("the logger provider", () => {
  test("matches the real package", () => {
    const provider: LoggerProvider = createLoggerProvider(createBridge(api));
    expect(provider.getLogger("")).toBe(provider.getLogger("unknown"));
  });

  test("records join the export with their scope, severity, body, event name and trace", () => {
    setApiLogSink({ level: "info", isSecret: secretKeys(), write: (item) => void written.push(item) });
    const logger = logs.getLogger("shop-lib", "2.0.0");
    trace.getTracer("shop-lib").startActiveSpan("price cart", (span) => {
      logger.emit({
        severityNumber: SeverityNumber.WARN,
        severityText: "WARN",
        body: { cart: 7, password: "hunter2" },
        eventName: "cart.priced",
        attributes: { "app.items": 3, token: "abc" },
        timestamp: new Date(1_700_000_000_000),
      });
      span.end();
    });
    const [item] = written;
    const spanContext = item === undefined ? undefined : { traceId: item.traceId, spanId: item.spanId };
    expect(item?.time).toBe(1_700_000_000_000);
    expect(item?.level).toBe("warn");
    expect(item?.attributes).toEqual({ "app.items": 3, token: "[redacted]" });
    expect(item?.api).toEqual({
      scope: { name: "shop-lib", version: "2.0.0" },
      severity: 13,
      severityText: "WARN",
      body: { cart: 7, password: "[redacted]" },
      eventName: "cart.priced",
    });
    expect(spanContext?.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(item?.sampled).toBe(true);
  });

  test("below the level, or with no sink: nothing; an unspecified severity passes", () => {
    const logger = logs.getLogger("quiet-lib");
    expect(logger.enabled({ severityNumber: SeverityNumber.DEBUG })).toBe(false);
    expect(logger.enabled({ severityNumber: SeverityNumber.ERROR })).toBe(true);
    expect(logger.enabled()).toBe(true);
    logger.emit({ severityNumber: SeverityNumber.DEBUG, body: "detail" });
    logger.emit({ body: "plain", observedTimestamp: [1_700_000_000, 0] });
    expect(written).toHaveLength(1);
    expect(written[0]?.time).toBe(1_700_000_000_000);
    expect(written[0]?.traceId).toBeNull();
    expect(written[0]?.api?.severity).toBe(0);
    setApiLogSink(null);
    expect(logger.enabled()).toBe(false);
    logger.emit({ body: "lost" });
    expect(written).toHaveLength(1);
  });

  test("an exception becomes exception attributes; bytes become base64", () => {
    const logger = logs.getLogger("err-lib");
    logger.emit({
      severityNumber: SeverityNumber.ERROR,
      exception: new TypeError("bad Bearer abc"),
      body: new Uint8Array([1, 2]),
    });
    logger.emit({ severityNumber: SeverityNumber.ERROR, exception: 42 });
    expect(written[0]?.attributes["exception.type"]).toBe("TypeError");
    expect(written[0]?.attributes["exception.message"]).toBe("bad Bearer [redacted]");
    expect(written[0]?.api?.body).toBe("AQI=");
    expect(written[1]?.attributes).toEqual({});
  });

  test("levelOf", () => {
    expect([1, 5, 9, 13, 17, 21].map(levelOf)).toEqual(["debug", "debug", "info", "warn", "error", "error"]);
  });
});

describe("encoding", () => {
  test("one scopeLogs entry per scope, the API's fields kept, in JSON and protobuf", () => {
    const logger = logs.getLogger("shop-lib", "2.0.0");
    logger.emit({ severityNumber: SeverityNumber.INFO, body: "priced", eventName: "cart.priced" });
    logger.emit({ severityNumber: SeverityNumber.INFO });
    const whippet: ExportedLog = {
      time: 1,
      observed: 1,
      level: "info",
      message: "signed in",
      attributes: {},
      traceId: null,
      spanId: null,
      sampled: false,
    };
    const body = encodeLogs([whippet, ...written], { "service.name": "shop" });
    const scopes = body.resourceLogs[0]?.scopeLogs ?? [];
    expect(scopes.map((entry) => entry.scope)).toEqual([
      { name: "whippet-lang", version: "0.0.0" },
      { name: "shop-lib", version: "2.0.0" },
    ]);
    expect(scopes[0]?.logRecords[0]).toMatchObject({
      severityNumber: SeverityNumber.INFO,
      severityText: "INFO",
      body: { stringValue: "signed in" },
    });
    expect(scopes[1]?.logRecords[0]).toMatchObject({
      severityNumber: SeverityNumber.INFO,
      body: { stringValue: "priced" },
      eventName: "cart.priced",
    });
    expect(scopes[1]?.logRecords[0]).not.toHaveProperty("severityText");
    expect(scopes[1]?.logRecords[1]).not.toHaveProperty("body");
    // event_name = 12 of LogRecord, as a length-delimited string.
    const bytes = Buffer.from(encodeMessage(LOGS_REQUEST, body)).toString("hex");
    expect(bytes).toContain(`620b${Buffer.from("cart.priced").toString("hex")}`);
  });
});

describe("the runtime", () => {
  test("with logs exported, a record emitted through the API reaches /v1/logs", async () => {
    const sent: string[] = [];
    const config = telemetryConfig({ endpoint: "http://collector.test", metrics: false }, {});
    const runtime = startTelemetry(config, {
      warn: () => undefined,
      info: () => undefined,
      fetch: (url, init) => {
        if (url.endsWith("/v1/logs") && typeof init.body === "string") sent.push(init.body);
        return Promise.resolve(Response.json({}));
      },
    });
    logs.getLogger("runtime-lib").emit({ severityNumber: SeverityNumber.ERROR, body: "boom" });
    await runtime?.stop();
    expect(sent.join("")).toContain('"name":"runtime-lib"');
    expect(logs.getLogger("runtime-lib").enabled()).toBe(false);
  });
});
