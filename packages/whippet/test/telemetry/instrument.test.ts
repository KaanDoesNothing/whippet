/**
 * The framework's instrumentation (decisions 0723 and 0728): database queries through the real SQLite driver,
 * outgoing requests that fail or carry credentials, and the request hooks' status rules.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { defineDatabase } from "../../src/db/index";
import { sqliteDriver } from "../../src/data/driver";
import { collectMetrics, resetMetrics, setMetricsEnabled } from "../../src/telemetry/metrics";
import { traceQuery } from "../../src/telemetry/instrument";
import { instrumentFetch, knownMethod, safeUrl, traceOutgoing } from "../../src/telemetry/outgoing";
import { noteStatus, requestFinished, requestStarted, spanName, traceFields } from "../../src/telemetry/http";
import { setPipeline, type FinishedSpan } from "../../src/telemetry/tracer";

let ended: FinishedSpan[] = [];
const on = (): void => {
  ended = [];
  setPipeline({ sampleRate: 1, onEnd: (span) => ended.push(span) });
  setMetricsEnabled(true);
};

afterEach(() => {
  setPipeline(null);
  setMetricsEnabled(false);
  resetMetrics();
});

describe("database queries", () => {
  test("a client span per statement, named by its summary, never its values; durations by operation", async () => {
    on();
    const driver = sqliteDriver(defineDatabase({ path: ":memory:", migrate: "manual" }));
    await driver.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT)");
    await driver.all("INSERT INTO users (name) VALUES (?)", ["ada-secret-name"]);
    expect(await driver.all("SELECT name FROM users WHERE id = ?", [1])).toEqual([{ name: "ada-secret-name" }]);
    await expect(driver.all("SELECT * FROM missing", [])).rejects.toThrow();
    expect(ended.map((span) => span.name)).toEqual(["INSERT users", "SELECT users", "SELECT missing"]);
    expect(ended[1]?.attributes).toEqual({
      "db.system.name": "sqlite",
      "db.operation.name": "SELECT",
      "db.collection.name": "users",
      "db.query.summary": "SELECT users",
    });
    expect(ended[2]?.status.code).toBe(2);
    expect(JSON.stringify(ended)).not.toContain("ada-secret-name");
    const duration = (await collectMetrics()).find((metric) => metric.name === "db.client.operation.duration");
    expect(duration?.points.map((point) => point.attributes)).toEqual([
      { "db.system.name": "sqlite", "db.operation.name": "INSERT", "db.collection.name": "users" },
      { "db.system.name": "sqlite", "db.operation.name": "SELECT", "db.collection.name": "users" },
      {
        "db.system.name": "sqlite",
        "db.operation.name": "SELECT",
        "db.collection.name": "missing",
        "error.type": "SQLiteError",
      },
    ]);
    await driver.close();
  });

  test("off: the statement runs untouched; a statement without a table is named by its operation", async () => {
    expect(await traceQuery("postgres", "SELECT 1", () => Promise.resolve(1))).toBe(1);
    on();
    await traceQuery("postgres", "BEGIN", () => Promise.resolve(null));
    expect(ended[0]).toMatchObject({ name: "BEGIN", attributes: { "db.system.name": "postgresql" } });
    expect(ended[0]?.attributes).not.toHaveProperty("db.collection.name");
  });
});

describe("outgoing requests", () => {
  test("methods and URLs as the conventions record them", () => {
    expect(knownMethod("get")).toBe("GET");
    expect(knownMethod("PURGE")).toBe("_OTHER");
    expect(safeUrl(new URL("https://u:p@api.example.com:8443/x?token=1&a=2"))).toBe(
      "https://[redacted]:[redacted]@api.example.com:8443/x?token=[redacted]&a=2",
    );
    expect(safeUrl(new URL("https://api.example.com/x"))).toBe("https://api.example.com/x");
  });

  test("a failed request ends the span with the error; a 4xx marks it failed", async () => {
    on();
    const url = new URL("http://api.test:8080/rates");
    await expect(
      traceOutgoing("POST", url, new Headers(), () => Promise.reject(new TypeError("connection refused"))),
    ).rejects.toThrow("connection refused");
    await traceOutgoing("GET", url, new Headers(), () => Promise.resolve(new Response("", { status: 404 })));
    expect(ended[0]).toMatchObject({
      name: "POST",
      kind: 3,
      status: { code: 2 },
      attributes: { "error.type": "TypeError", "server.port": 8080 },
    });
    expect(ended[1]).toMatchObject({ status: { code: 2 }, attributes: { "http.response.status_code": 404 } });
  });

  test("the global fetch wrapper: Request inputs keep their headers; a bad URL passes through", async () => {
    on();
    const seen: Headers[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = Object.assign(
      (_input: string | URL | Request, init?: RequestInit) => {
        seen.push(new Headers(init?.headers));
        return Promise.resolve(new Response("ok"));
      },
      { preconnect: original.preconnect },
    );
    const restore = instrumentFetch();
    try {
      await fetch(new Request("http://api.test/x", { method: "PUT", headers: { "x-app": "1" } }));
      await fetch("http://api.test/y", { headers: { traceparent: "00-custom" } });
      await fetch("not a url");
    } finally {
      restore();
      globalThis.fetch = original;
    }
    expect(seen[0]?.get("x-app")).toBe("1");
    expect(seen[0]?.get("traceparent")).toMatch(/^00-/);
    expect(seen[1]?.get("traceparent")).toBe("00-custom");
    expect(ended.map((span) => span.name)).toEqual(["PUT", "GET"]);
  });
});

describe("request hooks", () => {
  test("status from a noted error answer, Elysia's code, set.status, or 200; unknown requests are ignored", () => {
    on();
    const finish = (request: Request, extra: Partial<Parameters<typeof requestFinished>[0]> = {}) => {
      requestFinished({ request, set: {}, ...extra });
    };
    const noted = new Request("http://localhost/a");
    requestStarted(noted);
    noteStatus(noted, 303);
    finish(noted, { route: "/a" });
    const missing = new Request("http://localhost/b");
    requestStarted(missing);
    finish(missing, { code: "NOT_FOUND" });
    const teapot = new Request("http://localhost/c", { method: "PURGE" });
    requestStarted(teapot);
    expect(traceFields(teapot).traceId).toMatch(/^[0-9a-f]{32}$/);
    finish(teapot, { set: { status: 418 }, route: "" });
    const plain = new Request("http://localhost/d");
    requestStarted(plain);
    finish(plain, { set: { status: "Created" } });
    finish(new Request("http://localhost/never"));
    noteStatus(new Request("http://localhost/never"), 500);
    expect(traceFields(new Request("http://localhost/never"))).toEqual({});
    expect(ended.map((span) => [span.name, span.attributes["http.response.status_code"]])).toEqual([
      ["GET /a", 303],
      ["GET", 404],
      ["_OTHER", 418],
      ["GET", 200],
    ]);
    expect(spanName("GET", null)).toBe("GET");
  });

  test("off: nothing is recorded", () => {
    const request = new Request("http://localhost/");
    requestStarted(request);
    requestFinished({ request, set: {} });
    expect(traceFields(request)).toEqual({});
  });
});
