/**
 * Spans (decision 0720): nesting through async flows, sampling, errors without credentials, the off path, and
 * redaction of query strings.
 */
import { afterEach, describe, expect, test } from "bun:test";
import {
  SpanKind,
  activeSpan,
  enterSpan,
  isolated,
  redactedQuery,
  runInSpan,
  safeText,
  setPipeline,
  startSpan,
  tracingOn,
  withSpan,
  type FinishedSpan,
} from "../../src/telemetry/tracer";
import { span as appSpan, traceparent } from "../../src/telemetry/index";

let ended: FinishedSpan[] = [];
const on = (sampleRate = 1, redact: readonly string[] = []): void => {
  ended = [];
  setPipeline({ sampleRate, redact, onEnd: (span) => ended.push(span) });
};

afterEach(() => {
  setPipeline(null);
});

describe("while off", () => {
  test("every helper only calls through", async () => {
    expect(tracingOn()).toBe(false);
    expect(startSpan("x")).toBeUndefined();
    expect(activeSpan()).toBeUndefined();
    expect(await withSpan("x", {}, (span) => (span === undefined ? 1 : 2))).toBe(1);
    expect(await appSpan("x", {}, () => "ok")).toBe("ok");
    expect(traceparent()).toBeNull();
  });
});

describe("spans", () => {
  test("children nest through awaits and record attributes, kind and times", async () => {
    on();
    await withSpan("outer", { kind: SpanKind.server, attributes: { a: 1 } }, async (outer) => {
      outer?.setAttribute("b", "two");
      await Bun.sleep(1);
      await withSpan("inner", {}, async () => {
        expect(traceparent()).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
        await Bun.sleep(1);
      });
    });
    const [inner, outer] = ended;
    expect(outer).toMatchObject({ name: "outer", kind: 2, parentSpanId: null, attributes: { a: 1, b: "two" } });
    expect(inner).toMatchObject({ name: "inner", kind: 1, parentSpanId: outer?.spanId, traceId: outer?.traceId });
    expect((outer?.endTime ?? 0) - (outer?.startTime ?? 0)).toBeGreaterThan(1);
    expect(inner?.startTime).toBeGreaterThanOrEqual(outer?.startTime ?? Infinity);
  });

  test("a throw marks the span failed with an exception event, credentials removed, and is rethrown", async () => {
    on();
    const failing = withSpan("boom", {}, () => {
      throw new TypeError("refused Bearer abc.def");
    });
    await expect(failing).rejects.toThrow("refused");
    const [boom] = ended;
    expect(boom?.status).toEqual({ code: 2, message: "refused Bearer [redacted]" });
    expect(boom?.events[0]?.name).toBe("exception");
    expect(boom?.events[0]?.attributes).toMatchObject({ "exception.type": "TypeError" });
    expect(String(boom?.events[0]?.attributes["exception.stacktrace"])).not.toContain("abc.def");
  });

  test("a span ends once, ignores late changes, keeps at most 32 events and cuts long strings", () => {
    on();
    const span = startSpan("x", { attributes: { long: "y".repeat(5000) } });
    for (let i = 0; i < 40; i++) span?.addEvent(`e${String(i)}`);
    span?.recordError("plain failure");
    span?.updateName("renamed");
    span?.end();
    span?.setAttribute("late", true);
    span?.updateName("too late");
    span?.end();
    expect(ended).toHaveLength(1);
    expect(ended[0]?.name).toBe("renamed");
    expect(ended[0]?.events).toHaveLength(32);
    expect(ended[0]?.attributes.late).toBeUndefined();
    expect(String(ended[0]?.attributes.long).length).toBeLessThan(2100);
    span?.setStatus(1);
  });

  test("setStatus with and without a message", () => {
    on();
    const a = startSpan("a");
    a?.setStatus(2, "token=Bearer xyz");
    a?.end();
    const b = startSpan("b");
    b?.setStatus(1);
    b?.end();
    expect(ended[0]?.status).toEqual({ code: 2, message: "token=Bearer [redacted]" });
    expect(ended[1]?.status).toEqual({ code: 1 });
  });

  test("a remote parent's decision is followed; new traces use the rate", () => {
    on(0);
    const parent = {
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      spanId: "00f067aa0ba902b7",
      sampled: true,
      traceState: "a=1",
    };
    const child = startSpan("child", { parent });
    expect(child?.recording).toBe(true);
    expect(child?.context.traceState).toBe("a=1");
    child?.end();
    const dropped = startSpan("new");
    expect(dropped?.recording).toBe(false);
    dropped?.setAttribute("x", 1);
    dropped?.addEvent("e");
    dropped?.recordError(new Error("x"));
    dropped?.setStatus(2);
    dropped?.updateName("y");
    dropped?.end();
    expect(ended.map((span) => span.name)).toEqual(["child"]);
    // A sampled link keeps a new trace (a job queued by a sampled request).
    expect(startSpan("linked", { parent: null, links: [parent] })?.recording).toBe(true);
    // A child of an unsampled span is not sampled either.
    expect(startSpan("under", { parent: dropped ?? null })?.recording).toBe(false);
    on(1);
    expect(startSpan("unsampled parent", { parent: { ...parent, sampled: false } })?.recording).toBe(false);
  });

  test("a given trace id starts the trace", () => {
    on();
    expect(startSpan("x", { traceId: "3f2b8c1e5a6d4e7f8a9b0c1d2e3f4a5b" })?.context.traceId).toBe(
      "3f2b8c1e5a6d4e7f8a9b0c1d2e3f4a5b",
    );
  });

  test("enterSpan sets the current span for the flow; isolated keeps it from leaking", async () => {
    on();
    const outer = startSpan("outer");
    await runInSpan(outer, async () => {
      await isolated(async () => {
        enterSpan(startSpan("leaky", { parent: null }));
        await Bun.sleep(0);
        expect(activeSpan()?.context.spanId).not.toBe(outer?.context.spanId);
      });
      expect(activeSpan()?.context.spanId).toBe(outer?.context.spanId);
    });
  });

  test("the app's span helper takes attributes", async () => {
    on();
    expect(await appSpan("price cart", { "app.items": 3 }, () => 42)).toBe(42);
    expect(ended[0]).toMatchObject({ name: "price cart", attributes: { "app.items": 3 } });
  });
});

describe("redaction", () => {
  test("query values under secret names are hidden, also names from logging.redact", () => {
    on(1, ["ssn"]);
    expect(redactedQuery("?page=2&token=abc&SSN=1&q=a b")).toBe("page=2&token=[redacted]&SSN=[redacted]&q=a%20b");
    expect(redactedQuery("")).toBe("");
    expect(redactedQuery("?")).toBe("");
  });

  test("safeText removes credentials and cuts", () => {
    expect(safeText("Basic dXNlcjpwYXNz failed")).toBe("Basic [redacted] failed");
    expect(safeText("z".repeat(3000)).length).toBe(2049);
  });
});
