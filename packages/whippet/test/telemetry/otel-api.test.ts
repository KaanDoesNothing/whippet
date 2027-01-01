/**
 * The `@opentelemetry/api` bridge (decisions 0830 to 0832) with the real API package: spans made through the API
 * are Whippet spans in the current trace, nesting works both ways, propagation uses Whippet's trace context code,
 * and registration leaves an SDK's globals alone.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import {
  INVALID_SPAN_CONTEXT,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  context,
  propagation,
  trace,
  type ContextManager,
  type Span as ApiSpan,
  type TextMapPropagator,
  type TracerProvider,
} from "@opentelemetry/api";
import {
  attributesOf,
  createBridge,
  exceptionAttributes,
  millisOf,
  SUPPRESS_KEY,
} from "../../src/telemetry/otel-bridge";
import { telemetryConfig } from "../../src/telemetry/config";
import { GLOBAL_KEY, registerOtelApi, registeredGlobals } from "../../src/telemetry/otel-register";
import type { OtelApi, OtelSpan } from "../../src/telemetry/otel-types";
import { activeSpan, setPipeline, startSpan, withSpan, type FinishedSpan } from "../../src/telemetry/tracer";
import * as api from "@opentelemetry/api";

const ended: FinishedSpan[] = [];
const warnings: string[] = [];
let unregister: (() => void) | null = null;

beforeAll(async () => {
  setPipeline({ sampleRate: 1, onEnd: (span) => void ended.push(span) });
  unregister = await registerOtelApi({ warn: (message) => void warnings.push(message) });
});

afterAll(() => {
  unregister?.();
  setPipeline(null);
});

afterEach(() => {
  ended.length = 0;
  warnings.length = 0;
});

const tracer = () => trace.getTracer("test-library", "1.2.3");
const named = (name: string): FinishedSpan | undefined => ended.find((span) => span.name === name);

describe("the structural types", () => {
  test("match the real package", () => {
    // Compile-time checks: each part of the bridge is assignable to the API's own interface.
    const bridge = createBridge(api);
    const provider: TracerProvider = bridge.provider;
    const manager: ContextManager = bridge.contextManager;
    const propagator: TextMapPropagator = bridge.propagator;
    const span: ApiSpan = bridge.provider.getTracer("t").startSpan("x");
    const back: OtelSpan = trace.wrapSpanContext(INVALID_SPAN_CONTEXT);
    const module: OtelApi = api;
    expect([provider, manager, propagator, span, back, module].every((part) => typeof part === "object")).toBe(true);
  });
});

describe("the option", () => {
  test("off by default, true or false, nothing else", () => {
    expect(telemetryConfig(true, {})?.otelApi).toBe(false);
    expect(telemetryConfig({ otelApi: true }, {})?.otelApi).toBe(true);
    // A deliberately wrong value, as a JavaScript config could pass it.
    expect(() => telemetryConfig({ otelApi: "yes" } as never, {})).toThrow(
      "whippet: telemetry.otelApi: must be true or false. Use otelApi: true to record spans made with @opentelemetry/api.",
    );
  });
});

describe("registration", () => {
  test("registers all five globals", () => {
    expect(warnings).toEqual([]);
    expect(registeredGlobals()).toEqual(["trace", "context", "propagation", "metrics", "logs"]);
    expect(propagation.fields()).toEqual(["traceparent", "tracestate", "baggage"]);
  });

  test("an SDK registered first: a warning, nothing taken over", async () => {
    // The bridge is registered now, which is what an SDK's registration looks like to a second one.
    const second = await registerOtelApi({ warn: (message) => void warnings.push(message) });
    expect(second).toBeNull();
    expect(warnings[0]).toContain("already registered the global trace, context, propagation, metrics, logs");
    expect(warnings[0]).toStartWith("whippet: telemetry.otelApi:");
  });

  test("a missing package: a warning", async () => {
    const result = await registerOtelApi({
      warn: (message) => void warnings.push(message),
      load: () => Promise.reject(new Error("Cannot find package")),
    });
    expect(result).toBeNull();
    expect(warnings[0]).toContain("@opentelemetry/api is not installed");
  });

  test("something that is not the 1.x API: a warning", async () => {
    const result = await registerOtelApi({
      warn: (message) => void warnings.push(message),
      load: () => Promise.resolve({ trace: {} }),
    });
    expect(result).toBeNull();
    expect(warnings[0]).toContain("did not load as version 1.x");
  });

  test("the API refuses (another version's globals): a warning, and what was registered is undone", async () => {
    const saved: unknown = Reflect.get(globalThis, GLOBAL_KEY);
    Reflect.deleteProperty(globalThis, GLOBAL_KEY);
    const calls: string[] = [];
    const fake = {
      ...api,
      context: { setGlobalContextManager: () => true, disable: () => void calls.push("context") },
      trace: {
        setGlobalTracerProvider: () => false,
        wrapSpanContext: api.trace.wrapSpanContext,
        disable: () => void calls.push("trace"),
      },
      propagation: { setGlobalPropagator: () => true, disable: () => void calls.push("propagation") },
    };
    try {
      const result = await registerOtelApi({
        warn: (message) => void warnings.push(message),
        load: () => Promise.resolve(fake),
      });
      expect(result).toBeNull();
      expect(calls).toEqual(["context", "propagation"]);
      expect(warnings[0]).toContain("refused the registration");
    } finally {
      Reflect.set(globalThis, GLOBAL_KEY, saved);
    }
  });

  test("nothing registered: an empty list", () => {
    const saved: unknown = Reflect.get(globalThis, GLOBAL_KEY);
    Reflect.deleteProperty(globalThis, GLOBAL_KEY);
    try {
      expect(registeredGlobals()).toEqual([]);
    } finally {
      Reflect.set(globalThis, GLOBAL_KEY, saved);
    }
  });
});

describe("spans", () => {
  test("an API span is a child of Whippet's current span, with the library as its scope", async () => {
    await withSpan("GET /cart", {}, () => {
      expect(trace.getActiveSpan()?.spanContext().spanId).toBe(activeSpan()?.context.spanId ?? "");
      tracer().startSpan("price cart").end();
    });
    const request = named("GET /cart");
    const child = named("price cart");
    expect(child?.traceId).toBe(request?.traceId ?? "");
    expect(child?.parentSpanId).toBe(request?.spanId ?? "");
    expect(child?.scope).toEqual({ name: "test-library", version: "1.2.3" });
    expect(request?.scope).toBeUndefined();
  });

  test("getActiveSpan returns the same object while Whippet's span is current", async () => {
    await withSpan("outer", {}, () => {
      expect(trace.getActiveSpan()).toBe(trace.getActiveSpan());
    });
    expect(trace.getActiveSpan()).toBeUndefined();
  });

  test("startActiveSpan nests API spans and Whippet spans both ways", async () => {
    await withSpan("request", {}, async () => {
      await tracer().startActiveSpan("api outer", async (outer) => {
        await withSpan("whippet middle", {}, () => {
          tracer().startActiveSpan("api inner", { kind: SpanKind.CLIENT }, (inner) => {
            expect(trace.getActiveSpan()).toBe(inner);
            inner.end();
          });
        });
        // Back in the API span's flow after Whippet's span ended.
        expect(trace.getActiveSpan()).toBe(outer);
        outer.end();
      });
    });
    const request = named("request");
    const outer = named("api outer");
    const middle = named("whippet middle");
    const inner = named("api inner");
    expect(outer?.parentSpanId).toBe(request?.spanId ?? "");
    expect(middle?.parentSpanId).toBe(outer?.spanId ?? "");
    expect(inner?.parentSpanId).toBe(middle?.spanId ?? "");
    expect(inner?.kind).toBe(3);
    expect(new Set(ended.map((span) => span.traceId)).size).toBe(1);
  });

  test("startActiveSpan with an explicit context, and context.with of a stored context", () => {
    const parent = tracer().startSpan("parent");
    const stored = trace.setSpan(ROOT_CONTEXT, parent);
    tracer().startActiveSpan("child", {}, stored, (child) => {
      child.end();
    });
    context.with(stored, () => {
      expect(activeSpan()?.context.spanId).toBe(parent.spanContext().spanId);
      tracer().startSpan("sibling").end();
    });
    parent.end();
    expect(named("child")?.parentSpanId).toBe(parent.spanContext().spanId);
    expect(named("sibling")?.parentSpanId).toBe(parent.spanContext().spanId);
  });

  test("root: true and an explicit context without a span start new traces", async () => {
    await withSpan("request", {}, () => {
      tracer().startSpan("rooted", { root: true }).end();
      tracer().startSpan("detached", {}, ROOT_CONTEXT).end();
      context.with(ROOT_CONTEXT, () => {
        expect(trace.getActiveSpan()).toBeUndefined();
      });
    });
    expect(named("rooted")?.parentSpanId).toBeNull();
    expect(named("detached")?.parentSpanId).toBeNull();
    expect(named("rooted")?.traceId).not.toBe(named("request")?.traceId ?? "");
  });

  test("attributes, events, links, status, kind, times and names", () => {
    const linked = startSpan("other");
    linked?.end();
    const start = Date.now() - 50;
    const span = tracer().startSpan("work", {
      kind: SpanKind.PRODUCER,
      startTime: start,
      attributes: {
        "app.count": 2,
        "app.skip": undefined,
        "app.tags": ["a", null, "b"],
        "app.mixed": [1, "x"] as never,
      },
      links: [{ context: trace.wrapSpanContext(INVALID_SPAN_CONTEXT).spanContext() }],
    });
    expect(span.isRecording()).toBe(true);
    span
      .setAttribute("app.flag", true)
      .setAttributes({ "app.ratio": 0.5, "app.none": undefined, "app.big": Infinity })
      .addEvent("plain")
      .addEvent("with attributes", { "app.step": 1 })
      .addEvent("at a time", [Math.floor(start / 1000), 0])
      .addEvent("both", { "app.step": 2 }, new Date(start))
      .addLink({ context: { traceId: "4bf92f3577b34da6a3ce929d0e0e4736", spanId: "00f067aa0ba902b7", traceFlags: 1 } })
      .addLinks([
        {
          context: { traceId: "4bf92f3577b34da6a3ce929d0e0e4736", spanId: "00f067aa0ba902b8", traceFlags: 0 },
          attributes: { "app.why": "retry" },
        },
      ])
      .setStatus({ code: SpanStatusCode.UNSET })
      .setStatus({ code: SpanStatusCode.ERROR, message: "failed" })
      .updateName("renamed");
    span.end([Math.floor(start / 1000) + 1, 0]);
    span.end();
    span.setStatus({ code: SpanStatusCode.OK });
    expect(span.isRecording()).toBe(false);
    const done = named("renamed");
    expect(done?.kind).toBe(4);
    expect(done?.startTime).toBe(start);
    expect(done?.endTime).toBe((Math.floor(start / 1000) + 1) * 1000);
    expect(done?.attributes).toEqual({
      "app.count": 2,
      "app.tags": ["a", "b"],
      "app.flag": true,
      "app.ratio": 0.5,
      "app.big": "Infinity",
    });
    expect(done?.events.map((event) => event.name)).toEqual(["plain", "with attributes", "at a time", "both"]);
    expect(done?.events[2]?.time).toBe(Math.floor(start / 1000) * 1000);
    expect(done?.events[3]).toEqual({ name: "both", time: start, attributes: { "app.step": 2 } });
    expect(done?.links.map((link) => [link.context.spanId, link.context.sampled, link.attributes])).toEqual([
      ["00f067aa0ba902b7", true, {}],
      ["00f067aa0ba902b8", false, { "app.why": "retry" }],
    ]);
    expect(done?.status).toEqual({ code: 2, message: "failed" });
  });

  test("ok is final and only an error keeps a message", () => {
    const span = tracer().startSpan("ok");
    span.setStatus({ code: SpanStatusCode.OK, message: "ignored" });
    span.setStatus({ code: SpanStatusCode.ERROR, message: "too late" });
    span.end();
    expect(named("ok")?.status).toEqual({ code: 1 });
  });

  test("spanContext carries Whippet's ids, flags and trace state", async () => {
    const parent = {
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      spanId: "00f067aa0ba902b7",
      sampled: true,
      traceState: "vendor=1",
    };
    await withSpan("server", { parent }, () => {
      const seen = trace.getActiveSpan()?.spanContext();
      expect(seen?.traceId).toBe(parent.traceId);
      expect(seen?.spanId).toBe(activeSpan()?.context.spanId ?? "");
      expect(seen?.traceFlags).toBe(1);
      expect(seen?.isRemote).toBe(false);
      expect(seen?.traceState?.get("vendor")).toBe("1");
    });
    // An invalid span in a context is reported as it is; Whippet has no current span under it.
    const invalid = trace.wrapSpanContext(INVALID_SPAN_CONTEXT);
    context.with(trace.setSpan(ROOT_CONTEXT, invalid), () => {
      expect(trace.getActiveSpan()).toBe(invalid);
      expect(activeSpan()).toBeUndefined();
    });
  });

  test("an unsampled trace: spans are not recording but keep ids", () => {
    const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    const parent = trace.setSpanContext(ROOT_CONTEXT, { traceId, spanId: "00f067aa0ba902b7", traceFlags: 0 });
    const span = tracer().startSpan("dropped", {}, parent);
    expect(span.isRecording()).toBe(false);
    expect(span.spanContext().traceFlags).toBe(0);
    expect(span.spanContext().traceId).toBe(traceId);
    span.end();
    expect(named("dropped")).toBeUndefined();
  });

  test("suppressed tracing: no span", () => {
    const span = tracer().startSpan("suppressed", {}, ROOT_CONTEXT.setValue(SUPPRESS_KEY, true));
    expect(span.isRecording()).toBe(false);
    expect(trace.isSpanContextValid(span.spanContext())).toBe(false);
    span.end();
    expect(named("suppressed")).toBeUndefined();
  });

  test("tracing off after registration: spans record nothing", () => {
    setPipeline(null);
    try {
      const span = tracer().startSpan("off");
      expect(span.isRecording()).toBe(false);
    } finally {
      setPipeline({ sampleRate: 1, onEnd: (span) => void ended.push(span) });
    }
  });

  test("the same tracer for the same name and version; an empty name becomes unknown", () => {
    expect(trace.getTracer("a", "1")).toBe(trace.getTracer("a", "1"));
    trace.getTracer("").startSpan("nameless").end();
    expect(named("nameless")?.scope).toEqual({ name: "unknown" });
  });
});

describe("recordException", () => {
  test("adds an exception event as the semantic conventions name it, without changing the status", () => {
    const span = tracer().startSpan("failing");
    const error = new TypeError("bad token Bearer abc.def");
    span.recordException(error);
    span.recordException("plain text");
    span.recordException({ code: 42, message: "with code" }, Date.now());
    span.recordException({ name: "", message: "" });
    span.end();
    const done = named("failing");
    expect(done?.events.map((event) => event.name)).toEqual(["exception", "exception", "exception"]);
    expect(done?.events[0]?.attributes["exception.type"]).toBe("TypeError");
    expect(done?.events[0]?.attributes["exception.message"]).toBe("bad token Bearer [redacted]");
    expect(String(done?.events[0]?.attributes["exception.stacktrace"])).toContain("TypeError");
    expect(done?.events[1]?.attributes).toEqual({ "exception.message": "plain text" });
    expect(done?.events[2]?.attributes).toEqual({ "exception.type": "42", "exception.message": "with code" });
    expect(done?.status).toEqual({ code: 0 });
  });

  test("exceptionAttributes", () => {
    expect(exceptionAttributes({ name: "AbortError" })).toEqual({ "exception.type": "AbortError" });
    expect(exceptionAttributes({ name: "", message: "" })).toBeNull();
  });
});

describe("propagation", () => {
  test("inject writes Whippet's traceparent and tracestate", async () => {
    const parent = {
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      spanId: "00f067aa0ba902b7",
      sampled: true,
      traceState: "vendor=1",
    };
    let headers: Record<string, string> = {};
    let spanId = "";
    await withSpan("server", { parent }, () => {
      spanId = activeSpan()?.context.spanId ?? "";
      propagation.inject(context.active(), headers);
    });
    expect(headers).toEqual({ traceparent: `00-${parent.traceId}-${spanId}-01`, tracestate: "vendor=1" });
    headers = {};
    propagation.inject(ROOT_CONTEXT, headers);
    propagation.inject(ROOT_CONTEXT.setValue(SUPPRESS_KEY, true), headers);
    expect(headers).toEqual({});
  });

  test("extract reads them into a remote parent that API and Whippet spans follow", async () => {
    const carrier = {
      traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
      tracestate: ["a=1", "b=2"],
    };
    const extracted = propagation.extract(ROOT_CONTEXT, carrier, {
      keys: (value) => Object.keys(value),
      get: (value, key) => Reflect.get(value, key) as string | string[] | undefined, // The carrier's own values.
    });
    const remote = trace.getSpanContext(extracted);
    expect(remote?.isRemote).toBe(true);
    expect(remote?.traceState?.serialize()).toBe("a=1,b=2");
    await context.with(extracted, async () => {
      tracer().startSpan("api child").end();
      await withSpan("whippet child", {}, () => undefined);
    });
    for (const name of ["api child", "whippet child"]) {
      expect(named(name)?.traceId).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
      expect(named(name)?.parentSpanId).toBe("00f067aa0ba902b7");
      expect(named(name)?.traceState).toBe("a=1,b=2");
    }
  });

  test("an invalid traceparent leaves the context as it was", () => {
    const extracted = propagation.extract(ROOT_CONTEXT, { traceparent: "00-bad" });
    expect(extracted).toBe(ROOT_CONTEXT);
  });
});

describe("the context manager", () => {
  test("bind runs a function in the bound context; other values pass through", async () => {
    const key = api.createContextKey("app key");
    const bound = context.bind(ROOT_CONTEXT.setValue(key, "kept"), function (this: unknown, suffix: string) {
      return `${String(context.active().getValue(key))}${suffix}`;
    });
    expect(bound("!")).toBe("kept!");
    const object = { a: 1 };
    expect(context.bind(ROOT_CONTEXT, object)).toBe(object);
    // Other keys survive Whippet moving to a new span inside the context.
    await context.with(ROOT_CONTEXT.setValue(key, "baggage-like"), async () => {
      await withSpan("inside", {}, () => {
        expect(context.active().getValue(key)).toBe("baggage-like");
        expect(trace.getActiveSpan()?.spanContext().spanId).toBe(activeSpan()?.context.spanId ?? "");
      });
    });
  });

  test("attach makes a context current until disposed", () => {
    const span = tracer().startSpan("attached");
    const token = context.attach(trace.setSpan(ROOT_CONTEXT, span));
    expect(activeSpan()?.context.spanId).toBe(span.spanContext().spanId);
    token.dispose();
    expect(activeSpan()).toBeUndefined();
    span.end();
  });

  test("with passes this and the arguments", () => {
    const self = { base: 2 };
    const result = context.with(
      ROOT_CONTEXT,
      function (this: typeof self, a: number) {
        return this.base + a;
      },
      self,
      3,
    );
    expect(result).toBe(5);
  });

  test("enable and disable return the manager", () => {
    const manager = createBridge(api).contextManager;
    expect(manager.enable()).toBe(manager);
    expect(manager.disable()).toBe(manager);
  });
});

describe("helpers", () => {
  test("millisOf reads every time form", () => {
    expect(millisOf([1700000000, 500_000_000])).toBe(1700000000500);
    expect(millisOf(new Date(5))).toBe(5);
    const epoch = Date.now();
    expect(millisOf(epoch)).toBe(epoch);
    expect(millisOf(10)).toBe(performance.timeOrigin + 10);
  });

  test("attributesOf drops what OTLP cannot carry", () => {
    expect(attributesOf({ a: 1, b: undefined, c: [null, undefined], d: [true, null], e: [1, 2], f: { x: 1 } })).toEqual(
      { a: 1, c: [], d: [true], e: [1, 2] },
    );
    expect(attributesOf(undefined)).toEqual({});
  });
});
