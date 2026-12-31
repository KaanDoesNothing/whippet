/**
 * Overload protection and readiness (decision 0709): `http.maxConcurrent` with a short queue answers 503 with
 * Retry-After beyond capacity; `/_whippet/health/ready` fails while starting, draining or overloaded.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { stopGracefully } from "../../src/cli/shutdown";
import { whippet, type WhippetOptions } from "../../src/elysia";
import type { Context } from "../../src/index";
import { healthCheck } from "../../src/server/health";
import { overloadGate, STALE_AFTER } from "../../src/server/overload";
import { isDraining, markDraining } from "../../src/server/readiness";

const SECRET = "test-secret-".padEnd(64, "0");
// The plugin needs a context; these tests never read it.
const emptyContext = (): Context => Object.create(null) as Context;

afterEach(() => {
  markDraining(false);
});

const request = (path = "/") => new Request(`http://localhost${path}`);

describe("overloadGate", () => {
  test("is off without maxConcurrent, and checks its numbers", () => {
    expect(overloadGate(undefined, "/_whippet")).toBeNull();
    expect(overloadGate({}, "/_whippet")).toBeNull();
    expect(() => overloadGate({ maxConcurrent: 0 }, "/_whippet")).toThrow(
      "whippet: http.maxConcurrent: 0 is not a whole number of at least 1. Use a number such as 100.",
    );
    expect(() => overloadGate({ maxConcurrent: 1, queue: -1 }, "/_whippet")).toThrow("whippet: http.queue: -1");
    expect(() => overloadGate({ maxConcurrent: 1, queueTimeout: "soon" as never }, "/_whippet")).toThrow();
  });

  test("lets in maxConcurrent, queues the next in order, and refuses beyond the queue", async () => {
    const gate = overloadGate({ maxConcurrent: 2, queue: 1, queueTimeout: 5 }, "/_whippet");
    if (gate === null) throw new Error("gate");
    const [a, b, c, d] = [request("/a"), request("/b"), request("/c"), request("/d")];
    expect(await gate.enter(a)).toBeNull();
    expect(await gate.enter(b)).toBeNull();
    expect(gate.active).toBe(2);
    expect(gate.overloaded()).toBe(true);
    const waiting = gate.enter(c);
    const refused = await gate.enter(d);
    expect(refused?.status).toBe(503);
    expect(refused?.headers.get("retry-after")).toBe("5");
    expect(await refused?.text()).toBe("The server is busy. Try again shortly.");
    gate.leave(a);
    expect(await waiting).toBeNull();
    expect(gate.active).toBe(2);
    gate.leave(b);
    gate.leave(c);
    gate.leave(c);
    expect(gate.active).toBe(0);
    expect(gate.overloaded()).toBe(false);
  });

  test("a request that waits longer than queueTimeout gets 503", async () => {
    const gate = overloadGate({ maxConcurrent: 1, queueTimeout: 1 }, "/_whippet");
    if (gate === null) throw new Error("gate");
    expect(await gate.enter(request())).toBeNull();
    const started = Date.now();
    expect((await gate.enter(request()))?.status).toBe(503);
    expect(Date.now() - started).toBeGreaterThanOrEqual(950);
  });

  test("health checks, the push stream and WebSocket upgrades are never limited", async () => {
    const gate = overloadGate({ maxConcurrent: 1, queue: 0 }, "/_whippet");
    if (gate === null) throw new Error("gate");
    expect(await gate.enter(request())).toBeNull();
    expect((await gate.enter(request()))?.status).toBe(503);
    expect(await gate.enter(request("/_whippet/health/ready"))).toBeNull();
    expect(await gate.enter(request("/_whippet/events"))).toBeNull();
    expect(await gate.enter(new Request("http://localhost/chat", { headers: { upgrade: "websocket" } }))).toBeNull();
    expect(gate.active).toBe(1);
  });

  test("a place whose end was never reported is freed after a minute", async () => {
    const gate = overloadGate({ maxConcurrent: 1, queue: 1, queueTimeout: 1 }, "/_whippet");
    if (gate === null) throw new Error("gate");
    const realNow = Date.now;
    expect(await gate.enter(request())).toBeNull();
    try {
      Date.now = () => realNow() + STALE_AFTER + 1;
      expect(await gate.enter(request())).toBeNull();
    } finally {
      Date.now = realNow;
    }
  });
});

describe("readiness", () => {
  test("live is always 200; ready reports its state with 503 unless ready", async () => {
    let state: "ready" | "starting" | "draining" | "overloaded" = "starting";
    const health = healthCheck(
      "/_whippet",
      () => "b",
      () => state,
    );
    expect(health(request("/_whippet/health/live"))?.status).toBe(200);
    const starting = health(request("/_whippet/health/ready"));
    expect(starting?.status).toBe(503);
    expect(((await starting?.json()) as { status: string }).status).toBe("starting");
    state = "ready";
    expect(health(request("/_whippet/health/ready"))?.status).toBe(200);
    expect(health(new Request("http://localhost/_whippet/health/ready", { method: "HEAD" }))?.status).toBe(200);
    expect(health(request("/_whippet/health/other"))).toBeNull();
  });

  test("an app is ready once it listens, overloaded at capacity, and draining while it stops", async () => {
    let release: () => void = () => undefined;
    const slow = new Promise<void>((done) => {
      release = done;
    });
    const options: WhippetOptions = {
      secret: SECRET,
      context: emptyContext,
      health: true,
      http: { maxConcurrent: 1, queue: 0 },
    };
    const app = new Elysia()
      .use(whippet(options))
      .get("/slow", async () => {
        await slow;
        return "done";
      })
      .get("/fast", () => "fast");
    const before = await app.handle(request("/_whippet/health/ready"));
    expect(before.status).toBe(503);
    app.listen({ port: 0, hostname: "127.0.0.1" });
    const base = app.server?.url.href ?? "";
    try {
      const ready = await fetch(`${base}_whippet/health/ready`);
      expect(await ready.json()).toMatchObject({ status: "ready" });
      const pending = fetch(`${base}slow`);
      await Bun.sleep(50);
      const refused = await fetch(`${base}fast`);
      expect(refused.status).toBe(503);
      expect(refused.headers.get("retry-after")).toBe("5");
      const overloaded = await fetch(`${base}_whippet/health/ready`);
      expect(overloaded.status).toBe(503);
      expect(await overloaded.json()).toMatchObject({ status: "overloaded" });
      release();
      expect(await (await pending).text()).toBe("done");
      await Bun.sleep(20);
      // The place was given back when the response was sent.
      expect((await fetch(`${base}fast`)).status).toBe(200);
      // A static refusal answered before routing never takes a place.
      expect((await fetch(`${base}_whippet/health/live`)).status).toBe(200);
    } finally {
      await stopGracefully(app, 1000);
    }
    expect(isDraining()).toBe(false);
  });

  test("ready says draining once graceful shutdown begins", async () => {
    const app = new Elysia().use(whippet({ secret: SECRET, context: emptyContext, health: true }));
    app.listen({ port: 0, hostname: "127.0.0.1" });
    markDraining();
    const response = await app.handle(request("/_whippet/health/ready"));
    expect(await response.json()).toMatchObject({ status: "draining" });
    await stopGracefully(app, 1000);
  });
});
