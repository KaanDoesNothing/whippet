/**
 * Jobs and workers (decisions 0570 and 0574): `defineJob`, `enqueue` and its checks, retries with backoff on a
 * fake clock, timeouts, `JobFailure`, workers that wake when a job is queued, and stopping that finishes the jobs
 * in progress.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { t } from "elysia";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineJob, JobFailure, payloadCheck } from "../../src/jobs/define";
import { enqueue, jobsNow, setJobsClock } from "../../src/jobs/enqueue";
import { memoryBackend } from "../../src/jobs/memory";
import { sqliteBackend } from "../../src/jobs/sqlite";
import { jobsState } from "../../src/jobs/state";
import { processNext, runJobs, settleJobs, startWorkers } from "../../src/jobs/worker";

let now = 1_000_000;
beforeEach(() => {
  now = 1_000_000;
  setJobsClock(() => now);
  jobsState().backend = memoryBackend();
});
afterEach(async () => {
  setJobsClock(null);
  await settleJobs();
});

describe("defineJob", () => {
  test("resolves its settings and refuses bad ones", () => {
    const job = defineJob({ name: "w:settings", retries: 2, timeout: "2m", backoff: "30s", run: () => undefined });
    expect(job).toMatchObject({ maxAttempts: 3, timeout: 120_000, queue: "default" });
    expect(job.delayAfter(1)).toBe(30_000);
    expect(job.delayAfter(5)).toBe(30_000);
    const exponential = defineJob({ name: "w:exp", backoff: { delay: 10, max: "1m" }, run: () => undefined });
    expect([1, 2, 3, 4].map(exponential.delayAfter)).toEqual([10_000, 20_000, 40_000, 60_000]);
    const fixed = defineJob({ name: "w:fixed", backoff: { type: "fixed", delay: 7 }, run: () => undefined });
    expect(fixed.delayAfter(3)).toBe(7000);
    expect(defineJob({ name: "w:default", run: () => undefined }).delayAfter(1)).toBe(5000);
    expect(() => defineJob({ name: "bad name", run: () => undefined })).toThrow("`name` must be letters");
    // @ts-expect-error -- run is required; checked at runtime for JavaScript callers.
    expect(() => defineJob({ name: "w:norun" })).toThrow("`run` must be a function");
    expect(() => defineJob({ name: "w:r", retries: -1, run: () => undefined })).toThrow("`retries` must be");
    expect(() => defineJob({ name: "w:q", queue: "a b", run: () => undefined })).toThrow('queue "a b" must be');
    expect(() => defineJob({ name: "w:f", backoff: { factor: 20 }, run: () => undefined })).toThrow("factor");
    expect(() => defineJob({ name: "w:t", timeout: "soon" as "1s", run: () => undefined })).toThrow(
      "is not a duration",
    );
  });

  test("payload checks name the job and the path", () => {
    const check = payloadCheck(t.Object({ user: t.Object({ id: t.Number() }) }), 'job "x"');
    expect(() => {
      check({ user: { id: 1 } });
    }).not.toThrow();
    expect(() => {
      check({ user: { id: "1" } });
    }).toThrow('job "x": the payload does not match its schema at /user/id');
    expect(() => {
      payloadCheck(undefined, "x")(Symbol("anything"));
    }).not.toThrow();
  });
});

describe("enqueue", () => {
  const ping = defineJob({ name: "w:ping", schema: t.Object({ n: t.Number() }), run: () => undefined });

  test("checks the payload and options, and stores delay, priority, queue and key", async () => {
    await expect(enqueue(ping, { n: "x" } as never)).rejects.toThrow('job "w:ping": the payload does not match');
    const loose = defineJob({ name: "w:loose", run: () => undefined });
    await expect(enqueue(loose, { at: new Date() })).rejects.toThrow("payload.at is a Date");
    await expect(enqueue(ping, { n: 1 }, { priority: 1000 })).rejects.toThrow("priority must be");
    await expect(enqueue(ping, { n: 1 }, { key: "" })).rejects.toThrow("key must be 1 to 200");
    await expect(enqueue(ping, { n: 1 }, { queue: "no way" })).rejects.toThrow("must be letters");
    const first = await enqueue(ping, { n: 1 }, { delay: "5m", priority: 5, queue: "slow", key: "k" });
    expect(first.created).toBe(true);
    expect(await enqueue(ping, { n: 2 }, { key: "k" })).toEqual({ id: first.id, created: false });
    expect(await jobsState().backend.list("waiting", 5)).toMatchObject([
      { name: "w:ping", queue: "slow", priority: 5, runAt: now + 300_000, maxAttempts: 4, payload: { n: 1 } },
    ]);
    expect(jobsState().queues.has("slow")).toBe(true);
    await enqueue(ping, { n: 3 }, { delay: 0 });
    expect(await runJobs({ queues: ["default"] })).toEqual({ done: 1, retried: 0, failed: 0 });
    expect(jobsNow()).toBe(now);
  });
});

describe("processNext", () => {
  test("retries with backoff on the fake clock, then fails for good", async () => {
    const attempts: number[] = [];
    const errors: string[] = [];
    const flaky = defineJob({
      name: "w:flaky",
      retries: 2,
      backoff: { delay: 10 },
      run: (_, ctx) => {
        attempts.push(ctx.attempt);
        expect(ctx).toMatchObject({ name: "w:flaky", maxAttempts: 3, queue: "default" });
        expect(ctx.signal.aborted).toBe(false);
        throw new Error(`boom ${String(ctx.attempt)}`);
      },
    });
    await enqueue(flaky, {});
    const onError = (error: unknown) => errors.push(error instanceof Error ? error.message : "");
    expect(await processNext({ worker: "w", onError })).toBe("retried");
    expect(await processNext({ worker: "w" })).toBeNull();
    now += 9_999;
    expect(await processNext({ worker: "w" })).toBeNull();
    now += 1;
    expect(await processNext({ worker: "w", onError })).toBe("retried");
    now += 20_000;
    expect(await processNext({ worker: "w", onError })).toBe("failed");
    expect(attempts).toEqual([1, 2, 3]);
    expect(errors).toEqual(["boom 1", "boom 2", "boom 3"]);
    const [failed] = await jobsState().backend.list("failed", 5);
    expect(failed).toMatchObject({ name: "w:flaky", attempts: 3, error: "boom 3" });
  });

  test("JobFailure, an unknown job and a payload that no longer matches fail at once", async () => {
    const refuses = defineJob({
      name: "w:refuses",
      run: () => {
        throw new JobFailure("never");
      },
    });
    await enqueue(refuses, {});
    expect(await processNext({ worker: "w" })).toBe("failed");
    const { backend } = jobsState();
    await backend.add(
      { name: "w:gone", queue: "default", payload: {}, priority: 0, maxAttempts: 3, runAt: 0, key: null },
      0,
    );
    expect(await processNext({ worker: "w" })).toBe("failed");
    const strict = defineJob({ name: "w:strict", schema: t.Object({ id: t.Number() }), run: () => undefined });
    await backend.add(
      { name: strict.name, queue: "default", payload: { id: "x" }, priority: 0, maxAttempts: 3, runAt: 0, key: null },
      0,
    );
    expect(await processNext({ worker: "w" })).toBe("failed");
    const errors = (await backend.list("failed", 5)).map((job) => job.error ?? "");
    expect(errors.some((error) => error === "never")).toBe(true);
    expect(errors.some((error) => error.startsWith('No job is named "w:gone"'))).toBe(true);
    expect(errors.some((error) => error.includes("does not match its schema"))).toBe(true);
    // Long messages are cut.
    const long = defineJob({
      name: "w:long",
      retries: 0,
      run: () => {
        throw new Error("x".repeat(5000));
      },
    });
    await enqueue(long, {});
    await runJobs();
    const cut = (await backend.list("failed", 10)).find((job) => job.name === "w:long");
    expect(cut?.error?.length).toBe(2003);
  });

  test("a run past its timeout fails the attempt and aborts its signal", async () => {
    let signal: AbortSignal | null = null;
    const slow = defineJob({
      name: "w:slow",
      retries: 0,
      timeout: 1,
      run: async (_, ctx) => {
        signal = ctx.signal;
        await new Promise(() => undefined);
      },
    });
    await enqueue(slow, {});
    expect(await processNext({ worker: "w" })).toBe("failed");
    expect((signal as AbortSignal | null)?.aborted).toBe(true);
    expect((await jobsState().backend.list("failed", 5))[0]?.error).toBe("Job w:slow timed out after 1 s.");
  });

  test("a stop signal aborts the running job's signal", async () => {
    const controller = new AbortController();
    const watched = defineJob({
      name: "w:watched",
      run: (_, ctx) =>
        new Promise<void>((done) => {
          ctx.signal.addEventListener("abort", () => {
            done();
          });
          controller.abort(new Error("stopping"));
        }),
    });
    await enqueue(watched, {});
    expect(await processNext({ worker: "w", signal: controller.signal })).toBe("done");
  });
});

describe("startWorkers", () => {
  test("runs queued jobs at once, sleeps until delayed ones are due, and logs failures", async () => {
    setJobsClock(null);
    const ran: number[] = [];
    const lines: string[] = [];
    const counted = defineJob({
      name: "w:counted",
      retries: 0,
      schema: t.Object({ n: t.Number() }),
      run: ({ n }) => {
        if (n < 0) throw new Error("negative");
        ran.push(n);
      },
    });
    const workers = startWorkers({ concurrency: 2, pollInterval: 5000, log: (line) => lines.push(line) });
    await Bun.sleep(5);
    await enqueue(counted, { n: 1 });
    await enqueue(counted, { n: -1 });
    await Bun.sleep(30);
    expect(ran).toEqual([1]);
    expect(lines[0]).toMatch(/^whippet: job w:counted \(.+\) failed attempt 1: negative$/);
    // A delayed job: the workers sleep until it is due rather than the whole poll interval.
    await enqueue(counted, { n: 2 }, { delay: 1 });
    await Bun.sleep(1200);
    expect(ran).toEqual([1, 2]);
    await workers.stop();
    expect(jobsState().stops.size).toBe(0);
  });

  test("stopping waits for the jobs in progress and leases nothing new", async () => {
    setJobsClock(null);
    let release = (): void => undefined;
    const events: string[] = [];
    const held = defineJob({
      name: "w:held",
      run: async () => {
        events.push("started");
        await new Promise<void>((done) => {
          release = done;
        });
        events.push("finished");
      },
    });
    startWorkers({ concurrency: 1, pollInterval: 10 });
    await enqueue(held, {});
    await enqueue(held, {});
    await Bun.sleep(20);
    const stopping = settleJobs().then(() => events.push("stopped"));
    await Bun.sleep(10);
    expect(events).toEqual(["started"]);
    release();
    await stopping;
    expect(events).toEqual(["started", "finished", "stopped"]);
    expect((await jobsState().backend.counts()).waiting).toBe(1);
  });

  test("a backend that fails is logged and tried again", async () => {
    setJobsClock(null);
    const lines: string[] = [];
    const broken = memoryBackend();
    jobsState().backend = {
      ...broken,
      reserve: () => Promise.reject(new Error("down")),
      nextRunAt: () => Promise.reject(new Error("down")),
    };
    const workers = startWorkers({
      concurrency: 1,
      pollInterval: 10,
      queues: ["default"],
      log: (line) => lines.push(line),
    });
    await Bun.sleep(30);
    await workers.stop();
    expect(lines[0]).toBe("whippet: jobs: the queue backend failed: down");
  });

  test("two worker groups on one SQLite file run every job once", async () => {
    setJobsClock(null);
    const dir = mkdtempSync(join(tmpdir(), "whippet-workers-"));
    const path = join(dir, "q.sqlite");
    const seen: number[] = [];
    const once = defineJob({
      name: "w:once",
      schema: t.Object({ n: t.Number() }),
      run: async ({ n }) => {
        seen.push(n);
        await Bun.sleep(1);
      },
    });
    const first = sqliteBackend({ path });
    jobsState().backend = first;
    for (let n = 0; n < 30; n += 1) await enqueue(once, { n });
    const a = startWorkers({ concurrency: 3, pollInterval: 10, queues: ["default"] });
    // The second group reads the same file through its own connection, as another process would.
    const second = sqliteBackend({ path });
    const b = (async () => {
      while ((await second.counts()).waiting > 0) {
        const leased = await second.reserve(["default"], Date.now(), 60_000, "other");
        if (leased === null) continue;
        seen.push((leased.payload as { n: number }).n);
        await second.complete(leased.id, "other");
      }
    })();
    await b;
    while ((await first.counts()).running + (await first.counts()).waiting > 0) await Bun.sleep(5);
    await a.stop();
    expect(seen.sort((x, y) => x - y)).toEqual(Array.from({ length: 30 }, (_, n) => n));
    await first.close();
    await second.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
