/**
 * The metrics endpoint and the workers' relay (decisions 0726 and 0727), the DevTools waterfall (0729), the
 * framework's helpers (0728) and starting and stopping telemetry (0724).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { metricsEndpoint, metricsText, setMetricsRelay } from "../../src/telemetry/endpoint";
import { counter, histogram, resetMetrics, setMetricsEnabled } from "../../src/telemetry/metrics";
import { supervisorRelay, workerRelay, type MessageTarget } from "../../src/telemetry/relay";
import { waterfall } from "../../src/telemetry/waterfall";
import { querySummary, sourceFile, traceCache, traceEnqueue, traceJob, traced } from "../../src/telemetry/instrument";
import { collectMetrics } from "../../src/telemetry/metrics";
import {
  flushTelemetry,
  processResource,
  recentSpans,
  startTelemetry,
  stopTelemetry,
} from "../../src/telemetry/runtime";
import { telemetryConfig } from "../../src/telemetry/config";
import { activeSpan, setPipeline, type FinishedSpan } from "../../src/telemetry/tracer";
import { join } from "node:path";
import { supervise, type SpawnWorker } from "../../src/cli/supervisor";

afterEach(async () => {
  setMetricsRelay(null);
  await stopTelemetry();
  setPipeline(null);
  resetMetrics();
  setMetricsEnabled(false);
});

const TOKEN = "s3cret-token-1234567890";
const get = (headers: Record<string, string> = {}, path = "/_whippet/metrics", method = "GET") =>
  new Request(`http://localhost${path}`, { method, headers });

describe("metrics endpoint", () => {
  test("with a token: Bearer required, compared in constant time", async () => {
    counter("app.hits").add(1);
    const handle = metricsEndpoint("/_whippet/metrics", TOKEN);
    expect(handle(get(), "127.0.0.1")).not.toBeNull();
    expect((await handle(get(), "127.0.0.1"))?.status).toBe(401);
    expect((await handle(get({ authorization: "Bearer wrong" }), "1.2.3.4"))?.status).toBe(401);
    const ok = await handle(get({ authorization: `Bearer ${TOKEN}` }), "1.2.3.4");
    expect(ok?.status).toBe(200);
    expect(ok?.headers.get("content-type")).toBe("text/plain; version=0.0.4; charset=utf-8");
    expect(ok?.headers.get("cache-control")).toBe("no-store");
    expect(await ok?.text()).toContain("app_hits_total 1");
    const head = await handle(get({ authorization: `bearer ${TOKEN}` }, "/_whippet/metrics", "HEAD"), null);
    expect(await head?.text()).toBe("");
  });

  test("without a token: loopback peers only, and never through a proxy", async () => {
    const handle = metricsEndpoint("/_whippet/metrics", null);
    expect((await handle(get(), "127.0.0.1"))?.status).toBe(200);
    expect((await handle(get(), "::1"))?.status).toBe(200);
    expect((await handle(get(), "::ffff:127.0.0.1"))?.status).toBe(200);
    expect((await handle(get(), "10.0.0.2"))?.status).toBe(403);
    expect((await handle(get(), null))?.status).toBe(403);
    expect((await handle(get({ "x-forwarded-for": "8.8.8.8" }), "127.0.0.1"))?.status).toBe(403);
    expect((await handle(get({ forwarded: "for=8.8.8.8" }), "127.0.0.1"))?.status).toBe(403);
  });

  test("other paths and methods are not answered", () => {
    const handle = metricsEndpoint("/_whippet/metrics", null);
    expect(handle(get({}, "/other"), "127.0.0.1")).toBeNull();
    expect(handle(get({}, "/_whippet/metrics", "POST"), "127.0.0.1")).toBeNull();
  });
});

describe("workers relay", () => {
  test("one scrape gathers every worker's metrics with a worker label", async () => {
    counter("app.hits").add(2);
    // Two workers and a supervisor wired together in memory.
    const toSupervisor: { from: MessageTarget; message: unknown }[] = [];
    const supervisorLink = (from: () => MessageTarget): MessageTarget => ({
      send: (message) => {
        toSupervisor.push({ from: from(), message });
        queueMicrotask(() => {
          const next = toSupervisor.shift();
          if (next !== undefined) supervisor.handle(next.from, next.message);
        });
      },
    });
    const workerA = workerRelay(supervisorLink(() => targetA));
    const workerB = workerRelay(supervisorLink(() => targetB));
    const targetA: MessageTarget = { send: (message) => void workerA.handle(message) };
    const targetB: MessageTarget = { send: (message) => void workerB.handle(message) };
    const supervisor = supervisorRelay(() => [
      { index: 1, target: targetB },
      { index: 0, target: targetA },
    ]);
    setMetricsRelay(workerA.ask);
    const text = await metricsText();
    expect(text).toContain('app_hits_total{worker="0"} 2');
    expect(text).toContain('app_hits_total{worker="1"} 2');
    expect(text.indexOf('worker="0"')).toBeLessThan(text.indexOf('worker="1"'));
    expect(supervisor.handle(targetA, { type: "other", id: "x" })).toBe(false);
    expect(supervisor.handle(targetA, { type: "metrics-request" })).toBe(false);
    expect(workerA.handle({ type: "stop" })).toBe(false);
    expect(workerA.handle({ type: "metrics-result", id: "unknown", workers: "bad" })).toBe(true);
  });

  test("a silent worker is left out after the timeout; no worker answers at once", async () => {
    const answers: unknown[] = [];
    const asker: MessageTarget = { send: (message) => answers.push(message) };
    const silent: MessageTarget = { send: () => undefined };
    const broken: MessageTarget = {
      send: () => {
        throw new Error("closed");
      },
    };
    const relay = supervisorRelay(
      () => [
        { index: 0, target: silent },
        { index: 1, target: broken },
      ],
      20,
    );
    expect(relay.handle(asker, { type: "metrics-request", id: "r1" })).toBe(true);
    relay.handle(silent, { type: "metrics-snapshot", id: "r1", worker: "0", metrics: "not a list" });
    await Bun.sleep(40);
    expect(answers).toEqual([{ type: "metrics-result", id: "r1", workers: [] }]);
    const none = supervisorRelay(() => []);
    none.handle(asker, { type: "metrics-request", id: "r2" });
    expect(answers[1]).toEqual({ type: "metrics-result", id: "r2", workers: [] });
    const gone: MessageTarget = {
      send: () => {
        throw new Error("gone");
      },
    };
    supervisorRelay(() => []).handle(gone, { type: "metrics-request", id: "r3" });
  });

  test("the supervisor relays between its worker processes", async () => {
    counter("app.hits").add(1);
    const inboxes: unknown[][] = [];
    const askers: ((message: unknown) => void)[] = [];
    const spawn: SpawnWorker = (_env, onMessage) => {
      const inbox: unknown[] = [];
      inboxes.push(inbox);
      askers.push(onMessage);
      // The worker's side of the relay answers through the supervisor's IPC callback.
      const relay = workerRelay({
        send: (message) => {
          queueMicrotask(() => {
            onMessage(message);
          });
        },
      });
      queueMicrotask(() => {
        onMessage({ type: "ready", url: "http://x/" });
      });
      return {
        pid: inboxes.length,
        exited: new Promise<number>(() => undefined),
        send: (message) => {
          inbox.push(message);
          relay.handle(message);
        },
        kill: () => undefined,
      };
    };
    const group = supervise({ cmd: ["x"], cwd: ".", workers: 2, platform: "linux", spawn, log: () => undefined });
    expect(await group.ready).toBe(true);
    askers[0]?.({ type: "metrics-request", id: "scrape-1" });
    await Bun.sleep(50);
    const result = inboxes[0]?.find((message) => Reflect.get(message as object, "type") === "metrics-result");
    expect(Reflect.get(result as object, "workers")).toHaveLength(2);
  });

  test("a worker whose supervisor does not answer falls back to its own metrics", async () => {
    counter("app.own").add(1);
    const relay = workerRelay({ send: () => undefined }, 10);
    setMetricsRelay(relay.ask);
    const text = await metricsText();
    expect(text).toContain("app_own_total 1");
    setMetricsRelay(() => Promise.resolve([]));
    expect(await metricsText()).toContain("app_own_total 1");
  });
});

const finished = (
  spanId: string,
  parent: string | null,
  start: number,
  end: number,
  code: 0 | 2 = 0,
): FinishedSpan => ({
  traceId: "t".repeat(32),
  spanId,
  parentSpanId: parent,
  traceState: null,
  name: spanId,
  kind: 1,
  startTime: start,
  endTime: end,
  attributes: {},
  events: [],
  links: [],
  status: { code },
});

describe("waterfall", () => {
  test("parents before children, siblings by start, remote parents as roots", () => {
    expect(waterfall([])).toEqual([]);
    const rows = waterfall([
      finished("db", "load", 103, 104),
      finished("render", "req", 105, 108, 2),
      finished("load", "req", 102, 104.5),
      finished("req", "remote", 100, 110),
    ]);
    expect(rows.map((row) => [row.name, row.depth, row.start, row.ms, row.error])).toEqual([
      ["req", 0, 0, 10, false],
      ["load", 1, 2, 2.5, false],
      ["db", 2, 3, 1, false],
      ["render", 1, 5, 3, true],
    ]);
  });
});

describe("framework helpers", () => {
  test.each([
    ['SELECT * FROM "users" WHERE id = ?', "SELECT users"],
    ["select count(*) from posts p join users u on u.id = p.user_id", "SELECT posts"],
    ["INSERT INTO comments (body) VALUES (?) RETURNING *", "INSERT comments"],
    ["UPDATE OR REPLACE users SET name = ?", "UPDATE users"],
    ["update `users` set x = 1", "UPDATE users"],
    ["DELETE FROM sessions WHERE expires < ?", "DELETE sessions"],
    ["CREATE TABLE IF NOT EXISTS whippet_jobs (id TEXT)", "CREATE whippet_jobs"],
    // A FROM inside a function call is not a table; a parenthesised SELECT (a subquery) still names its table.
    ["SELECT EXTRACT(EPOCH FROM now() - pg_last_xact_replay_timestamp()) AS lag", "SELECT"],
    ["SELECT TRIM(BOTH ' ' FROM name) FROM people", "SELECT people"],
    ["SELECT * FROM (SELECT id FROM users) t", "SELECT users"],
    ["SELECT pg_try_advisory_lock(42) AS taken", "SELECT"],
    ["-- comment\n/* block */ BEGIN", "BEGIN"],
    ["", "SQL"],
  ])("summarizes %j as %j", (text, summary) => {
    expect(querySummary(text).summary).toBe(summary);
  });

  test("source files are relative to the working directory", () => {
    expect(sourceFile(join(process.cwd(), "app", "pages", "index.whip"))).toBe("app/pages/index.whip");
    expect(sourceFile(join(process.cwd(), "..", "elsewhere", "x.ts"))).toBe("x.ts");
  });

  test("off: every helper only calls through", async () => {
    expect(await traced("x", {}, () => Promise.resolve(1))).toBe(1);
    expect(
      await traceCache("c", (report) => {
        report("hit");
        return Promise.resolve(2);
      }),
    ).toBe(2);
    expect(await traceEnqueue("j", "q", (trace) => Promise.resolve({ id: String(trace) }))).toEqual({
      id: "undefined",
    });
    expect(await traceJob({ id: "1", name: "j", queue: "q", attempts: 1 }, () => Promise.resolve("done"))).toBe("done");
  });

  test("on: jobs link back to the enqueue span; outcomes and cache results are counted", async () => {
    const ended: FinishedSpan[] = [];
    setPipeline({ sampleRate: 1, onEnd: (span) => ended.push(span) });
    setMetricsEnabled(true);
    const queued = await traceEnqueue("welcome", "mail", (trace) => Promise.resolve({ id: "job-1", trace }));
    const trace = queued.trace ?? "";
    expect(trace).toMatch(/^00-/);
    expect(
      await traceJob({ id: "job-1", name: "welcome", queue: "mail", attempts: 1, trace }, () =>
        Promise.resolve("done"),
      ),
    ).toBe("done");
    expect(
      await traceJob({ id: "job-2", name: "welcome", queue: "mail", attempts: 2 }, () => Promise.resolve("retried")),
    ).toBe("retried");
    const failing = traceJob({ id: "job-3", name: "welcome", queue: "mail", attempts: 1 }, () =>
      Promise.reject(new Error("x")),
    );
    await expect(failing).rejects.toThrow("x");
    const [send, run, retried, failed] = ended;
    expect(send).toMatchObject({ name: "send mail", kind: 4, attributes: { "messaging.message.id": "job-1" } });
    expect(run).toMatchObject({
      name: "process mail",
      kind: 5,
      parentSpanId: null,
      attributes: { "whippet.job.outcome": "done" },
    });
    expect(run?.links[0]?.context.spanId).toBe(send?.spanId);
    expect(run?.traceId).not.toBe(send?.traceId);
    expect(retried?.status.code).toBe(2);
    expect(failed?.status.code).toBe(2);
    await traceCache("user", (report) => {
      report("hit");
      return Promise.resolve(1);
    });
    await traced("live action", { "whippet.component": "Counter" }, () => {
      expect(activeSpan()).toBeDefined();
      return Promise.resolve();
    });
    const metrics = await collectMetrics();
    expect(metrics.find((metric) => metric.name === "whippet.jobs.processed")?.points).toHaveLength(3);
    expect(metrics.find((metric) => metric.name === "whippet.cache.lookups")?.points).toEqual([
      { attributes: { "whippet.cache.name": "user", "whippet.cache.result": "hit" }, value: 1 },
    ]);
    expect(ended.map((span) => span.name)).toContain("cache user");
    histogram("unused");
  });
});

describe("runtime", () => {
  test("nothing starts without config or DevTools", () => {
    expect(startTelemetry(null, { warn: () => undefined, info: () => undefined })).toBeNull();
  });

  test("the console exporter writes a record per span; DevTools keep recent spans; stop restores fetch", async () => {
    const original = globalThis.fetch;
    const lines: { message: string; fields: Record<string, unknown> }[] = [];
    const warnings: string[] = [];
    startTelemetry(telemetryConfig({ exporter: "console", metrics: false }, { OTEL_EXPORTER_OTLP_PROTOCOL: "grpc" }), {
      warn: (message) => warnings.push(message),
      info: (message, fields) => lines.push({ message, fields }),
      devtools: true,
    });
    expect(globalThis.fetch).not.toBe(original);
    expect(warnings[0]).toContain("grpc");
    const ended = await traced("work", { n: 1 }, () => Promise.resolve(activeSpan()?.context.traceId ?? ""));
    expect(lines[0]).toMatchObject({ message: "span work", fields: { attributes: { n: 1 }, status: 0 } });
    expect(recentSpans(ended).map((span) => span.name)).toEqual(["work"]);
    await flushTelemetry();
    await stopTelemetry();
    expect(globalThis.fetch).toBe(original);
  });

  test("OTLP export of spans and metrics to a collector, flushed on stop", async () => {
    const bodies: { path: string; body: unknown }[] = [];
    const config = telemetryConfig({ endpoint: "http://collector.test" }, {});
    const runtime = startTelemetry(config, {
      warn: () => undefined,
      info: () => undefined,
      fetch: (url, init) => {
        // The exporter always sends a JSON string.
        bodies.push({ path: new URL(url).pathname, body: JSON.parse(init.body as string) });
        return Promise.resolve(Response.json({}));
      },
    });
    counter("app.c").add(1);
    await traced("a", {}, () => Promise.resolve());
    // A second start replaces the first, which stops and sends what it had.
    await runtime?.stop();
    expect(bodies.map((entry) => entry.path).sort()).toEqual(["/v1/metrics", "/v1/traces"]);
    const resource = processResource({ "service.name": "x" }, { WHIPPET_WORKER_ID: "3" });
    expect(resource).toMatchObject({ "service.name": "x", "whippet.worker.id": "3", "process.runtime.name": "bun" });
  });
});
