/**
 * Workers (decision 0700): the supervisor with real Bun processes sharing a port, and its logic with fake
 * processes (several workers, a platform without port sharing, failures and timeouts).
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseServeArgs } from "../../src/cli/commands";
import { runStartWorkers } from "../../src/cli/start";
import {
  canOverlap,
  MAX_BACKOFF,
  parseWorkers,
  supervise,
  workerCount,
  type SpawnWorker,
  type WorkerProcess,
} from "../../src/cli/supervisor";
import { Elysia, type AnyElysia } from "elysia";
import { EventEmitter } from "node:events";
import { firstSignal, reportStartFailure, requestedWorkers, runWorkers, serveAsWorker } from "../../src/cli/workers";

const temp = mkdtempSync(join(tmpdir(), "whippet-workers-"));
afterAll(() => {
  rmSync(temp, { recursive: true, force: true });
});

const WORKER = join(import.meta.dir, "fixtures", "workers", "worker.ts");

function freePort(): number {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const port = probe.port ?? 0;
  void probe.stop(true);
  return port;
}

describe("options", () => {
  test("parseWorkers, requestedWorkers and the start arguments", () => {
    expect(parseWorkers("4")).toBe(4);
    expect(parseWorkers("auto")).toBe("auto");
    for (const bad of [undefined, "0", "257", "x", "1.5"]) {
      expect(parseWorkers(bad)).toBe("--workers needs a number from 1 to 256, or auto.");
    }
    expect(requestedWorkers(["--workers", "2"], { WHIPPET_WORKERS: "3" })).toBe(2);
    expect(requestedWorkers([], { WHIPPET_WORKERS: "auto" })).toBe("auto");
    expect(requestedWorkers([], { WHIPPET_WORKERS: "" })).toBeUndefined();
    expect(requestedWorkers([], {})).toBeUndefined();
    expect(parseServeArgs(["--workers", "3"], temp, true, true)).toEqual({ root: temp, workers: 3 });
    expect(parseServeArgs(["--workers", "x"], temp, true, true)).toBe(
      "--workers needs a number from 1 to 256, or auto.",
    );
    expect(parseServeArgs(["--workers", "3"], temp)).toBe("Unknown option --workers.");
  });

  test("workerCount: several only on Linux, one elsewhere with a note", () => {
    expect(workerCount(4, "linux")).toEqual({ count: 4, note: null });
    expect(workerCount("auto", "linux", 8)).toEqual({ count: 8, note: null });
    expect(workerCount(1, "win32")).toEqual({ count: 1, note: null });
    const windows = workerCount(4, "win32");
    expect(windows.count).toBe(1);
    expect(windows.note).toBe(
      "4 workers need the port to be shared (SO_REUSEPORT), which Bun supports only on Linux; running 1 worker " +
        "on win32. It is still restarted when it crashes.",
    );
    expect(workerCount("auto", "darwin", 0).count).toBe(1);
    expect(canOverlap("linux")).toBe(true);
    expect(canOverlap("win32")).toBe(true);
    expect(canOverlap("darwin")).toBe(false);
  });
});

describe("real workers", () => {
  test("serve, restart after a crash, restart one at a time without refusing, and stop", async () => {
    const port = freePort();
    const logs: string[] = [];
    const { count } = workerCount(2);
    const group = supervise({
      cmd: [process.execPath, WORKER],
      cwd: temp,
      workers: count,
      env: { PORT: String(port) },
      timeout: 2000,
      backoff: 50,
      log: (text) => logs.push(text),
    });
    try {
      expect(await group.ready).toBe(true);
      expect(group.pids()).toHaveLength(count);
      const base = `http://127.0.0.1:${String(port)}`;
      const answer = await (await fetch(base)).text();
      expect(group.pids().map((pid) => `worker ${String(pid)}`)).toContain(answer);

      // A crash: the worker is started again after the backoff.
      const before = group.pids();
      await fetch(`${base}/crash`);
      const deadline = Date.now() + 10_000;
      while (
        Date.now() < deadline &&
        (group.pids().length < count || group.pids().every((pid) => before.includes(pid)))
      ) {
        await Bun.sleep(50);
      }
      expect(group.pids()).toHaveLength(count);
      expect(group.pids().some((pid) => !before.includes(pid))).toBe(true);
      expect(logs.some((line) => /worker \d exited with 3; restarting in 50 ms\./.test(line))).toBe(true);

      // A rolling restart: requests keep being answered, a slow one in flight finishes.
      const old = group.pids();
      const slow = fetch(`${base}/slow`).then((response) => response.status);
      const polling = { on: true };
      const statuses: number[] = [];
      const poll = (async () => {
        while (polling.on) {
          statuses.push(
            await fetch(base).then(
              (response) => response.status,
              () => 0,
            ),
          );
          await Bun.sleep(10);
        }
      })();
      expect(await group.restart()).toBe(true);
      polling.on = false;
      await poll;
      expect(await slow).toBe(200);
      expect(statuses.length).toBeGreaterThan(0);
      expect(statuses.every((status) => status === 200)).toBe(true);
      expect(group.pids().every((pid) => !old.includes(pid))).toBe(true);
    } finally {
      await group.stop();
    }
    expect(group.pids()).toEqual([]);
    expect(
      await fetch(`http://127.0.0.1:${String(port)}`).then(
        () => "open",
        () => "closed",
      ),
    ).toBe("closed");
  }, 30_000);

  test("a worker that cannot start fails the group", async () => {
    const fail = join(temp, "fail");
    writeFileSync(fail, "");
    const logs: string[] = [];
    const group = supervise({
      cmd: [process.execPath, WORKER],
      cwd: temp,
      workers: 1,
      env: { PORT: String(freePort()), TEST_FAIL_FILE: fail },
      log: (text) => logs.push(text),
    });
    expect(await group.ready).toBe(false);
    expect(logs.join("\n")).toContain("worker 0 could not start: told to fail");
    expect(await group.restart()).toBe(false);
    await group.stop();
  }, 20_000);
});

/** A fake worker process the tests drive by hand. */
interface Fake extends WorkerProcess {
  readonly env: Record<string, string>;
  readonly messages: unknown[];
  ready(): void;
  fail(message: string): void;
  exit(code: number): void;
}

function fakes(options: { readonly autoReady?: boolean; readonly stopExits?: boolean } = {}) {
  const made: Fake[] = [];
  let pid = 100;
  const spawn: SpawnWorker = (env, onMessage) => {
    let finish: (code: number) => void = () => undefined;
    const exited = new Promise<number>((done) => {
      finish = done;
    });
    pid += 1;
    const fake: Fake = {
      pid,
      env,
      messages: [],
      exited,
      send(message) {
        this.messages.push(message);
        if (options.stopExits !== false) {
          queueMicrotask(() => {
            finish(0);
          });
        }
      },
      kill: () => {
        finish(137);
      },
      ready: () => {
        onMessage({ type: "ready", url: "http://x/" });
      },
      fail: (message) => {
        onMessage({ type: "error", message });
      },
      exit: (code) => {
        finish(code);
      },
    };
    made.push(fake);
    if (options.autoReady !== false) {
      queueMicrotask(() => {
        fake.ready();
      });
    }
    return fake;
  };
  return { made, spawn };
}

describe("supervisor logic", () => {
  test("several workers get their ids and port settings; stop asks each to stop", async () => {
    const { made, spawn } = fakes();
    const group = supervise({ cmd: [], cwd: temp, workers: 3, platform: "linux", spawn, log: () => undefined });
    expect(await group.ready).toBe(true);
    expect(made.map((fake) => fake.env.WHIPPET_WORKER_ID)).toEqual(["0", "1", "2"]);
    expect(made.every((fake) => fake.env.WHIPPET_REUSE_PORT === "1" && fake.env.WHIPPET_WORKERS === "3")).toBe(true);
    expect(made.every((fake) => fake.env.WHIPPET_SUPERVISED === "1")).toBe(true);
    await group.stop();
    expect(made.every((fake) => JSON.stringify(fake.messages) === '[{"type":"stop"}]')).toBe(true);
  });

  test("Windows workers allow sharing, so a replacement takes the port over", async () => {
    const { made, spawn } = fakes();
    const group = supervise({ cmd: [], cwd: temp, workers: 1, platform: "win32", spawn, log: () => undefined });
    await group.ready;
    expect(made[0]?.env.WHIPPET_REUSE_PORT).toBe("1");
    expect(await group.restart()).toBe(true);
    expect(made[1]?.env.WHIPPET_REUSE_PORT).toBe("1");
    // The new one listened before the old one was asked to stop.
    expect(made[0]?.messages).toEqual([{ type: "stop" }]);
    await group.stop();
  });

  test("without port sharing the old worker stops first, and comes back if the new one fails", async () => {
    const { made, spawn } = fakes({ autoReady: false });
    const logs: string[] = [];
    const group = supervise({ cmd: [], cwd: temp, workers: 1, platform: "darwin", spawn, log: (t) => logs.push(t) });
    made[0]?.ready();
    expect(made[0]?.env.WHIPPET_REUSE_PORT).toBe("0");
    await group.ready;
    const restarting = group.restart();
    await Bun.sleep(5);
    expect(made[0]?.messages).toEqual([{ type: "stop" }]);
    made[1]?.fail("port in use");
    await Bun.sleep(5);
    made[2]?.ready();
    expect(await restarting).toBe(false);
    expect(logs.join("\n")).toContain("the new worker 0 could not start; the running one stays.");
    expect(group.pids()).toEqual([made[2]?.pid ?? 0]);
    await group.stop();
  });

  test("a failed replacement keeps the running worker where ports are shared", async () => {
    const { made, spawn } = fakes({ autoReady: false });
    const group = supervise({ cmd: [], cwd: temp, workers: 1, platform: "linux", spawn, log: () => undefined });
    made[0]?.ready();
    await group.ready;
    const restarting = group.restart();
    await Bun.sleep(5);
    made[1]?.exit(1);
    expect(await restarting).toBe(false);
    expect(group.pids()).toEqual([made[0]?.pid ?? 0]);
    expect(made[0]?.messages).toEqual([]);
    await group.stop();
  });

  test("crashes back off, doubling up to the cap, and a failed restart tries again", async () => {
    const { made, spawn } = fakes({ autoReady: false });
    const logs: string[] = [];
    const group = supervise({
      cmd: [],
      cwd: temp,
      workers: 1,
      platform: "linux",
      spawn,
      backoff: 10,
      log: (text) => logs.push(text),
    });
    made[0]?.ready();
    await group.ready;
    made[0]?.exit(1);
    await Bun.sleep(30);
    made[1]?.fail("still broken");
    await Bun.sleep(40);
    made[2]?.ready();
    await Bun.sleep(5);
    expect(group.pids()).toEqual([made[2]?.pid ?? 0]);
    made[2]?.exit(2);
    await Bun.sleep(5);
    expect(logs.join("\n")).toContain("worker 0 exited with 1; restarting in 10 ms.");
    expect(logs.join("\n")).toContain("worker 0 exited with 2; restarting in 40 ms.");
    expect(MAX_BACKOFF).toBe(30_000);
    await group.stop();
  });

  test("a worker that never listens is killed after startTimeout; one that ignores stop is killed", async () => {
    const { made, spawn } = fakes({ autoReady: false, stopExits: false });
    const logs: string[] = [];
    const group = supervise({
      cmd: [],
      cwd: temp,
      workers: 1,
      platform: "linux",
      spawn,
      startTimeout: 20,
      timeout: 0,
      log: (text) => logs.push(text),
    });
    expect(await group.ready).toBe(false);
    expect(logs.join("\n")).toContain("worker 0 did not listen within 20 ms.");
    expect(await made[0]?.exited).toBe(137);
  });

  test("stopping during startup stops what started", async () => {
    const { made, spawn } = fakes({ autoReady: false });
    const group = supervise({ cmd: [], cwd: temp, workers: 1, platform: "linux", spawn, log: () => undefined });
    const stopping = group.stop();
    made[0]?.ready();
    await stopping;
    expect(await group.ready).toBe(false);
    expect(made[0]?.messages).toEqual([{ type: "stop" }]);
  });

  test("runWorkers logs the platform note, runs until asked, and fails when a worker cannot start", async () => {
    const { spawn } = fakes();
    const logs: string[] = [];
    let release: () => void = () => undefined;
    const until = new Promise<void>((done) => {
      release = done;
    });
    const running = runWorkers({
      cmd: [],
      cwd: temp,
      requested: 3,
      platform: "win32",
      spawn,
      log: (text) => logs.push(text),
      error: (text) => logs.push(text),
      until: () => until,
    });
    await Bun.sleep(10);
    release();
    expect(await running).toBe(0);
    expect(logs[0]).toContain("whippet start: 3 workers need the port to be shared");
    expect(logs).toContain("whippet start: stopped");

    const broken = fakes({ autoReady: false });
    const failing = runWorkers({
      cmd: [],
      cwd: temp,
      requested: 1,
      platform: "linux",
      spawn: broken.spawn,
      log: () => undefined,
      error: (text) => logs.push(text),
      until: () => new Promise(() => undefined),
    });
    await Bun.sleep(5);
    broken.made[0]?.fail("nope");
    expect(await failing).toBe(1);
    expect(logs.at(-1)).toBe("whippet start: a worker could not start, so none runs. Its output above says why.");
  });

  test("runStartWorkers needs a build", async () => {
    const errors: string[] = [];
    const code = await runStartWorkers({
      root: temp,
      workers: 2,
      log: () => undefined,
      error: (text) => errors.push(text),
    });
    expect(code).toBe(1);
    expect(errors[0]).toContain("Run `whippet build` first.");
  });
});

describe("the worker side", () => {
  test("reports ready, and stops gracefully once on stop, disconnect or SIGTERM; ignores Ctrl+C", async () => {
    const app = new Elysia().get("/", () => "hi");
    app.listen({ port: 0, hostname: "127.0.0.1" });
    const host = new EventEmitter() as EventEmitter & { sent: unknown[]; send(message: unknown): void };
    host.sent = [];
    host.send = (message) => {
      host.sent.push(message);
    };
    const exits: number[] = [];
    serveAsWorker(app, 1000, (code) => exits.push(code), host);
    expect(host.sent).toEqual([{ type: "ready", url: app.server?.url.href ?? "" }]);
    host.emit("SIGINT");
    host.emit("message", "noise");
    host.emit("message", { type: "other" });
    expect(app.server).not.toBeNull();
    host.emit("message", { type: "stop" });
    host.emit("disconnect");
    host.emit("SIGTERM");
    await Bun.sleep(50);
    expect(exits).toEqual([0]);
  });

  test("a failed stop exits with 1; a start failure is reported", async () => {
    // A stand-in with the two members stopGracefully reads: a server, and a stop that fails.
    const broken = { server: {}, stop: () => Promise.reject(new Error("stuck")) } as unknown as AnyElysia;
    const host = new EventEmitter();
    const exits: number[] = [];
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void errors.push(args[0]);
    try {
      serveAsWorker(broken, 10, (code) => exits.push(code), host);
      host.emit("disconnect");
      await Bun.sleep(30);
      const sent: unknown[] = [];
      reportStartFailure(new Error("port in use"), (code) => exits.push(code), { send: (m: unknown) => sent.push(m) });
      reportStartFailure("plain", (code) => exits.push(code), {});
      expect(sent).toEqual([{ type: "error", message: "port in use" }]);
    } finally {
      console.error = original;
    }
    expect(exits).toEqual([1, 1, 1]);
    expect(errors.length).toBeGreaterThanOrEqual(2);
  });

  test("firstSignal resolves on the first signal and exits on a second", async () => {
    const exits: number[] = [];
    const signal = firstSignal((code) => exits.push(code));
    process.emit("SIGTERM");
    await signal.received;
    process.emit("SIGINT");
    signal.dispose();
    expect(exits).toEqual([1]);
  });

  test("runWorkers stops on a signal when no until is given", async () => {
    const { spawn } = fakes();
    const running = runWorkers({
      cmd: [],
      cwd: temp,
      requested: 1,
      platform: "linux",
      spawn,
      log: () => undefined,
      error: () => undefined,
    });
    await Bun.sleep(10);
    process.emit("SIGTERM");
    expect(await running).toBe(0);
  });
});
