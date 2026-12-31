/**
 * W3C Trace Context (decision 0721): `traceparent` and `tracestate` parsing edge cases, ids and ratio sampling.
 */
import { describe, expect, test } from "bun:test";
import {
  extractContext,
  formatTraceparent,
  injectContext,
  parseTraceparent,
  parseTracestate,
  randomSpanId,
  randomTraceId,
  sampledByRatio,
  traceIdOf,
} from "../../src/telemetry/context";

const TRACE = "4bf92f3577b34da6a3ce929d0e0e4736";
const SPAN = "00f067aa0ba902b7";
const VALID = `00-${TRACE}-${SPAN}-01`;

describe("traceparent", () => {
  test("reads a valid header and the sampled bit by mask", () => {
    expect(parseTraceparent(VALID)).toEqual({ traceId: TRACE, spanId: SPAN, sampled: true });
    expect(parseTraceparent(`00-${TRACE}-${SPAN}-00`)?.sampled).toBe(false);
    // Bits other than the lowest are reserved: 0x03 is sampled, 0x02 is not.
    expect(parseTraceparent(`00-${TRACE}-${SPAN}-03`)?.sampled).toBe(true);
    expect(parseTraceparent(`00-${TRACE}-${SPAN}-02`)?.sampled).toBe(false);
    expect(parseTraceparent(`  ${VALID}  `)).not.toBeNull();
  });

  test.each([
    ["missing", null],
    ["empty", ""],
    ["short", VALID.slice(0, 54)],
    ["version ff", `ff-${TRACE}-${SPAN}-01`],
    ["version not hex", `0g-${TRACE}-${SPAN}-01`],
    ["upper case", VALID.toUpperCase()],
    ["zero trace id", `00-${"0".repeat(32)}-${SPAN}-01`],
    ["zero span id", `00-${TRACE}-${"0".repeat(16)}-01`],
    ["version 00 with more fields", `${VALID}-extra`],
    ["wrong delimiter", `00_${TRACE}-${SPAN}-01`],
    ["trace delimiter", `00-${TRACE}_${SPAN}-01`],
    ["span delimiter", `00-${TRACE}-${SPAN}_01`],
    ["flags not hex", `00-${TRACE}-${SPAN}-zz`],
    ["two headers joined", `${VALID}, ${VALID}`],
  ])("restarts the trace on %s", (_name, value) => {
    expect(parseTraceparent(value)).toBeNull();
  });

  test("a higher version is read at the fixed positions, with or without more fields", () => {
    expect(parseTraceparent(`cc-${TRACE}-${SPAN}-01`)).toEqual({ traceId: TRACE, spanId: SPAN, sampled: true });
    expect(parseTraceparent(`cc-${TRACE}-${SPAN}-01-what-the-future-holds`)?.traceId).toBe(TRACE);
    expect(parseTraceparent(`cc-${TRACE}-${SPAN}-01what`)).toBeNull();
  });

  test("writes version 00 with only the sampled flag", () => {
    expect(formatTraceparent({ traceId: TRACE, spanId: SPAN, sampled: true })).toBe(VALID);
    expect(formatTraceparent({ traceId: TRACE, spanId: SPAN, sampled: false })).toBe(`00-${TRACE}-${SPAN}-00`);
  });
});

describe("tracestate", () => {
  test("keeps valid members, trims optional white space and skips empty ones", () => {
    expect(parseTracestate("congo=t61rcWkgMzE, rojo=00f067aa0ba902b7")).toBe("congo=t61rcWkgMzE,rojo=00f067aa0ba902b7");
    expect(parseTracestate("\tfoo=1 ,, bar@tenant=2")).toBe("foo=1,bar@tenant=2");
  });

  test.each([
    ["missing", null],
    ["only commas", " , ,"],
    ["no equals", "foo"],
    ["empty key", "=1"],
    ["upper-case key", "Foo=1"],
    ["value with equals", "foo=a=b"],
    ["value too long", `foo=${"x".repeat(257)}`],
    ["value with a control character", "foo=a\u0001b"],
    ["duplicate key", "foo=1,foo=2"],
    ["more than 32 members", Array.from({ length: 33 }, (_, i) => `k${String(i)}=v`).join(",")],
  ])("drops %s", (_name, value) => {
    expect(parseTracestate(value)).toBeNull();
  });

  test("a long header loses members over 128 characters first, then from the end", () => {
    const long = `big=${"x".repeat(200)}`;
    const small = Array.from({ length: 30 }, (_, i) => `k${String(i).padStart(2, "0")}=${"v".repeat(20)}`);
    const out = parseTracestate([long, ...small].join(",")) ?? "";
    expect(out).not.toContain("big=");
    expect(out.length).toBeLessThanOrEqual(512);
    expect(out.startsWith("k00=")).toBe(true);
    expect(out.split(",").length).toBeLessThan(30);
  });
});

describe("extract and inject", () => {
  test("tracestate is read only with a valid traceparent", () => {
    expect(extractContext(new Headers({ traceparent: VALID, tracestate: "a=1" }))).toEqual({
      traceId: TRACE,
      spanId: SPAN,
      sampled: true,
      traceState: "a=1",
    });
    expect(extractContext(new Headers({ traceparent: "bad", tracestate: "a=1" }))).toBeNull();
    expect(extractContext(new Headers({ tracestate: "a=1" }))).toBeNull();
  });

  test("inject sets both headers but never replaces the caller's traceparent", () => {
    const headers = new Headers();
    injectContext(headers, { traceId: TRACE, spanId: SPAN, sampled: true, traceState: "a=1" });
    expect(headers.get("traceparent")).toBe(VALID);
    expect(headers.get("tracestate")).toBe("a=1");
    const own = new Headers({ traceparent: "mine" });
    injectContext(own, { traceId: TRACE, spanId: SPAN, sampled: false, traceState: null });
    expect(own.get("traceparent")).toBe("mine");
    const plain = new Headers();
    injectContext(plain, { traceId: TRACE, spanId: SPAN, sampled: false, traceState: null });
    expect(plain.has("tracestate")).toBe(false);
  });
});

describe("ids and sampling", () => {
  test("random ids are lowercase hex of the right length", () => {
    expect(randomTraceId()).toMatch(/^[0-9a-f]{32}$/);
    expect(randomSpanId()).toMatch(/^[0-9a-f]{16}$/);
    expect(randomTraceId()).not.toBe(randomTraceId());
  });

  test("a request id (UUID) becomes the trace id", () => {
    expect(traceIdOf("3F2B8C1E-5A6D-4E7F-8A9B-0C1D2E3F4A5B")).toBe("3f2b8c1e5a6d4e7f8a9b0c1d2e3f4a5b");
    expect(traceIdOf("not-a-uuid")).toBeNull();
    expect(traceIdOf("00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  test("the ratio sampler is deterministic per trace and close to the rate", () => {
    expect(sampledByRatio(TRACE, 1)).toBe(true);
    expect(sampledByRatio(TRACE, 0)).toBe(false);
    expect(sampledByRatio(`${"f".repeat(19)}0000000000000`, 0.01)).toBe(true);
    expect(sampledByRatio("f".repeat(32), 0.99)).toBe(false);
    let kept = 0;
    for (let i = 0; i < 4000; i++) if (sampledByRatio(randomTraceId(), 0.25)) kept++;
    expect(kept / 4000).toBeGreaterThan(0.2);
    expect(kept / 4000).toBeLessThan(0.3);
  });
});
