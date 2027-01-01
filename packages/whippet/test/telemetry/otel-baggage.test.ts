/**
 * W3C baggage with the `@opentelemetry/api` bridge (decision 0857), with the real API package: the header is read
 * into the API's context on incoming requests and written on outgoing ones, within the specification's limits,
 * and never copied into span attributes.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { ROOT_CONTEXT, context, propagation, type Baggage } from "@opentelemetry/api";
import {
  MAX_BAGGAGE_BYTES,
  MAX_BAGGAGE_MEMBERS,
  baggageIn,
  baggageIsolated,
  baggageOut,
  formatBaggage,
  parseBaggage,
} from "../../src/telemetry/baggage";
import { requestStarted } from "../../src/telemetry/http";
import { membersOf, SUPPRESS_KEY } from "../../src/telemetry/otel-bridge";
import { registerOtelApi } from "../../src/telemetry/otel-register";
import { traceOutgoing } from "../../src/telemetry/outgoing";
import { setPipeline, type FinishedSpan } from "../../src/telemetry/tracer";

const ended: FinishedSpan[] = [];
let unregister: (() => void) | null = null;

beforeAll(async () => {
  setPipeline({ sampleRate: 1, onEnd: (span) => void ended.push(span) });
  unregister = await registerOtelApi({ warn: () => undefined });
});

afterAll(() => {
  unregister?.();
  setPipeline(null);
});

afterEach(() => {
  ended.length = 0;
});

const entries = (baggage: Baggage | undefined) => membersOf(baggage);
const withEntries = (pairs: Record<string, string>) =>
  propagation.setBaggage(
    ROOT_CONTEXT,
    propagation.createBaggage(Object.fromEntries(Object.entries(pairs).map(([key, value]) => [key, { value }]))),
  );

describe("the header", () => {
  test("parsed: percent-decoded values, properties kept, invalid members skipped, the last of a key wins", () => {
    expect(
      parseBaggage(" tenant = acme%20corp ; ttl=60 ;, plan=free,,bad key=1,noequals,x=a b,y=%E0%A4%A,plan=pro"),
    ).toEqual([
      { key: "tenant", value: "acme corp", metadata: "ttl=60" },
      { key: "plan", value: "pro" },
    ]);
    expect(parseBaggage(null)).toEqual([]);
    expect(parseBaggage(undefined)).toEqual([]);
    expect(parseBaggage("__proto__=x")).toEqual([{ key: "__proto__", value: "x" }]);
  });

  test("parsed within 64 members and 8192 bytes, whole members only", () => {
    const many = Array.from({ length: 70 }, (_, index) => `k${String(index)}=v`).join(",");
    expect(parseBaggage(many)).toHaveLength(MAX_BAGGAGE_MEMBERS);
    const big = `a=${"x".repeat(5000)},b=${"y".repeat(5000)},c=z`;
    expect(parseBaggage(big).map((member) => member.key)).toEqual(["a"]);
  });

  test("formatted: values encoded, bad keys skipped, within the limits", () => {
    expect(
      formatBaggage([
        { key: "tenant", value: "acme corp, ltd;" },
        { key: "bad key", value: "x" },
      ]),
    ).toBe("tenant=acme%20corp%2C%20ltd%3B");
    expect(
      formatBaggage([
        { key: "a", value: "1", metadata: "ttl=60" },
        { key: "b", value: "2", metadata: "" },
      ]),
    ).toBe("a=1;ttl=60,b=2");
    expect(formatBaggage([])).toBeNull();
    const many = Array.from({ length: 70 }, (_, index) => ({ key: `k${String(index)}`, value: "v" }));
    expect(formatBaggage(many)?.split(",")).toHaveLength(MAX_BAGGAGE_MEMBERS);
    const formatted = formatBaggage([
      { key: "a", value: "x".repeat(5000) },
      { key: "b", value: "y".repeat(5000) },
      { key: "c", value: "z" },
    ]);
    expect(formatted?.split(",").map((member) => member.split("=")[0])).toEqual(["a", "c"]);
    expect(formatted?.length).toBeLessThanOrEqual(MAX_BAGGAGE_BYTES);
  });
});

describe("the propagator", () => {
  test("inject writes baggage, with or without a span", () => {
    const carrier: Record<string, string> = {};
    propagation.inject(withEntries({ tenant: "acme corp" }), carrier);
    expect(carrier).toEqual({ baggage: "tenant=acme%20corp" });
    const suppressed: Record<string, string> = {};
    propagation.inject(withEntries({ tenant: "acme" }).setValue(SUPPRESS_KEY, true), suppressed);
    expect(suppressed).toEqual({});
  });

  test("extract reads baggage with properties, with or without traceparent", () => {
    const extracted = propagation.extract(ROOT_CONTEXT, {
      baggage: ["tenant=acme;ttl=60", "plan=pro"],
      traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
    });
    expect(entries(propagation.getBaggage(extracted))).toEqual([
      { key: "tenant", value: "acme", metadata: "ttl=60" },
      { key: "plan", value: "pro" },
    ]);
    const alone = propagation.extract(ROOT_CONTEXT, { baggage: "a=1" });
    expect(entries(propagation.getBaggage(alone))).toEqual([{ key: "a", value: "1" }]);
    expect(propagation.extract(ROOT_CONTEXT, { baggage: "=,;" })).toBe(ROOT_CONTEXT);
    expect(propagation.fields()).toContain("baggage");
  });
});

describe("requests", () => {
  test("an incoming request's baggage is the active baggage of its flow; the next request starts without it", async () => {
    await (async () => {
      await Promise.resolve();
      requestStarted(new Request("http://localhost/a", { headers: { baggage: "tenant=acme,user.id=42" } }));
      expect(entries(propagation.getActiveBaggage())).toEqual([
        { key: "tenant", value: "acme" },
        { key: "user.id", value: "42" },
      ]);
      requestStarted(new Request("http://localhost/b"));
      expect(propagation.getActiveBaggage()).toBeUndefined();
    })();
  });

  test("an outgoing request carries the active baggage, never as span attributes; a caller's header is kept", async () => {
    const headers = new Headers();
    await context.with(withEntries({ tenant: "acme", "user.id": "42" }), () =>
      traceOutgoing("GET", new URL("https://api.example.com/rates"), headers, () => Promise.resolve(new Response())),
    );
    expect(headers.get("baggage")).toBe("tenant=acme,user.id=42");
    const client = ended.find((span) => span.name === "GET");
    expect(Object.keys(client?.attributes ?? {}).some((key) => key.includes("tenant") || key.includes("user"))).toBe(
      false,
    );

    const own = new Headers({ baggage: "mine=1" });
    context.with(withEntries({ tenant: "acme" }), () => {
      baggageOut(own);
    });
    expect(own.get("baggage")).toBe("mine=1");
    const none = new Headers();
    baggageOut(none);
    expect(none.has("baggage")).toBe(false);
  });

  test("an in-process dispatch keeps its baggage to itself", async () => {
    await (async () => {
      await Promise.resolve();
      baggageIn(new Headers({ baggage: "page=1" }));
      const result = baggageIsolated(() => {
        baggageIn(new Headers({ baggage: "inner=1" }));
        return entries(propagation.getActiveBaggage());
      });
      expect(result).toEqual([{ key: "inner", value: "1" }]);
      expect(entries(propagation.getActiveBaggage())).toEqual([{ key: "page", value: "1" }]);
    })();
  });

  test("without the bridge, nothing reads or writes baggage", async () => {
    unregister?.();
    try {
      const headers = new Headers();
      baggageIn(new Headers({ baggage: "a=1" }));
      baggageOut(headers);
      expect(headers.has("baggage")).toBe(false);
      expect(baggageIsolated(() => 7)).toBe(7);
    } finally {
      unregister = await registerOtelApi({ warn: () => undefined });
    }
  });
});
