/**
 * Requests answered before routing (decision 0762) get a short server span named by what answered them and the
 * request duration metric; `http.server.active_requests` cannot leak when Elysia never reports a response's end
 * (decision 0763).
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { answeredEarly, requestArrived, requestFinished, requestStarted } from "../../src/telemetry/http";
import { collectMetrics, resetMetrics, setMetricsEnabled } from "../../src/telemetry/metrics";
import { setPipeline, type FinishedSpan } from "../../src/telemetry/tracer";

const ended: FinishedSpan[] = [];

beforeEach(() => {
  ended.length = 0;
  resetMetrics();
  setPipeline({ sampleRate: 1, onEnd: (span) => void ended.push(span) });
  setMetricsEnabled(true);
});

afterEach(() => {
  setPipeline(null);
  setMetricsEnabled(false);
  resetMetrics();
});

async function series(name: string) {
  const metric = (await collectMetrics()).find((entry) => entry.name === name);
  return metric?.points ?? [];
}

describe("answered before routing", () => {
  test("passes through when telemetry is off, and continues when nothing answered", () => {
    setPipeline(null);
    setMetricsEnabled(false);
    const request = new Request("http://localhost/a.txt");
    requestArrived(request);
    const response = new Response("x");
    expect(answeredEarly(request, response, "static")).toBe(response);
    expect(answeredEarly(request, null, "static")).toBeUndefined();
    expect(answeredEarly(request, undefined, "static")).toBeUndefined();
  });

  test("a public file: a server span from the arrival, and the duration metric", async () => {
    const request = new Request("http://localhost/logo.png?token=abc", {
      headers: { traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01" },
    });
    requestArrived(request);
    await Bun.sleep(5);
    answeredEarly(request, new Response("png", { headers: { "content-type": "image/png" } }), "static");
    const span = ended[0];
    expect(span?.name).toBe("GET static");
    expect(span?.kind).toBe(2);
    expect(span?.parentSpanId).toBe("00f067aa0ba902b7");
    expect(span?.attributes).toMatchObject({
      "http.request.method": "GET",
      "url.path": "/logo.png",
      "url.query": "token=[redacted]",
      "http.response.status_code": 200,
      "whippet.answered_by": "static",
    });
    expect((span?.endTime ?? 0) - (span?.startTime ?? 0)).toBeGreaterThanOrEqual(4);
    const points = await series("http.server.request.duration");
    expect(points[0]?.attributes).toEqual({
      "http.request.method": "GET",
      "http.response.status_code": 200,
      "whippet.answered_by": "static",
    });
  });

  test("an HTML file is prerendered; health checks are counted, not traced; refusals mark errors", async () => {
    const html = new Request("http://localhost/about");
    answeredEarly(html, new Response("<p>", { headers: { "content-type": "text/html; charset=utf-8" } }), "static");
    answeredEarly(new Request("http://localhost/_whippet/health"), Response.json({ status: "ok" }), "health");
    answeredEarly(
      new Request("http://localhost/", { method: "POST" }),
      new Response("busy", { status: 503 }),
      "overload",
    );
    expect(ended.map((span) => span.name)).toEqual(["GET prerendered", "POST overload"]);
    expect(ended[1]?.status.code).toBe(2);
    expect(ended[1]?.attributes["error.type"]).toBe("503");
    const by = (await series("http.server.request.duration")).map((point) => point.attributes["whippet.answered_by"]);
    expect(by).toEqual(["prerendered", "health", "overload"]);
  });

  test("metrics only, without tracing", async () => {
    setPipeline(null);
    const request = new Request("http://localhost/app.js");
    requestArrived(request);
    answeredEarly(request, new Response("js"), "script");
    expect(ended).toHaveLength(0);
    expect(await series("http.server.request.duration")).toHaveLength(1);
  });

  test("a routed request's span and duration start at its arrival", async () => {
    const request = new Request("http://localhost/users/1");
    requestArrived(request);
    await Bun.sleep(5);
    requestStarted(request);
    requestFinished({ request, route: "/users/:id", set: {} });
    const span = ended[0];
    expect(span?.name).toBe("GET /users/:id");
    expect((span?.endTime ?? 0) - (span?.startTime ?? 0)).toBeGreaterThanOrEqual(4);
  });
});

describe("active requests", () => {
  const active = async (): Promise<number> => {
    const point = (await series("http.server.active_requests"))[0];
    return point !== undefined && "value" in point ? point.value : 0;
  };

  test("a request whose end is never reported is taken off once it is collected", async () => {
    // In a function, so nothing on this stack keeps the request alive.
    (() => {
      requestStarted(new Request("http://localhost/never-finished"));
    })();
    expect(await active()).toBe(1);
    for (let attempt = 0; attempt < 50 && (await active()) !== 0; attempt++) {
      Bun.gc(true);
      await Bun.sleep(10);
    }
    expect(await active()).toBe(0);
  });

  test("a finished request is taken off once, never again when collected", async () => {
    (() => {
      const request = new Request("http://localhost/finished");
      requestStarted(request);
      requestFinished({ request, set: { status: 200 } });
    })();
    expect(await active()).toBe(0);
    for (let attempt = 0; attempt < 5; attempt++) {
      Bun.gc(true);
      await Bun.sleep(10);
    }
    expect(await active()).toBe(0);
  });

  test("totals reset in between are left alone", async () => {
    const request = new Request("http://localhost/across-reset");
    requestStarted(request);
    resetMetrics();
    requestFinished({ request, set: {} });
    expect(await active()).toBe(0);
  });
});
