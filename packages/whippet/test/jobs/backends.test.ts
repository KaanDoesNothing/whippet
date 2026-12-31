/**
 * The queue backends (decisions 0571 to 0573) against one contract: memory, SQLite, and Redis through a double
 * (and a real server when WHIPPET_TEST_REDIS_URL is set). Leases, priorities, delays, idempotency keys, crashed
 * workers and the failed jobs.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LEASE_EXPIRED, type NewJob, type QueueBackend } from "../../src/jobs/backend";
import { memoryBackend } from "../../src/jobs/memory";
import { redisBackend } from "../../src/jobs/redis";
import { sqliteBackend } from "../../src/jobs/sqlite";
import { fakeRedis } from "./fake-redis";

const dir = mkdtempSync(join(tmpdir(), "whippet-jobs-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const job = (overrides: Partial<NewJob> = {}): NewJob => ({
  name: "ping",
  queue: "default",
  payload: { n: 1 },
  priority: 0,
  maxAttempts: 2,
  runAt: 1000,
  key: null,
  ...overrides,
});

const realRedis = Bun.env.WHIPPET_TEST_REDIS_URL;
const makers: [string, () => QueueBackend][] = [
  ["memory", () => memoryBackend()],
  ["sqlite", () => sqliteBackend({ path: ":memory:" })],
  ["redis double", () => redisBackend({ client: fakeRedis(), base: "t" })],
];
if (realRedis !== undefined && realRedis !== "") {
  makers.push(["redis", () => redisBackend({ url: realRedis, base: `whippet-test-${crypto.randomUUID()}` })]);
}

describe.each(makers)("%s backend", (_, make) => {
  test("leases due jobs by priority, then time, to one worker at a time", async () => {
    const backend = make();
    const low = await backend.add(job({ runAt: 500 }), 0);
    const high = await backend.add(job({ priority: 10, runAt: 900 }), 1);
    await backend.add(job({ runAt: 5000 }), 2);
    await backend.add(job({ queue: "mail", runAt: 0 }), 3);
    expect(await backend.nextRunAt(["default"])).toBe(500);
    expect(await backend.counts()).toEqual({ waiting: 4, running: 0, failed: 0 });

    const first = await backend.reserve(["default"], 1000, 100, "w1");
    expect(first).toMatchObject({ id: high.id, state: "running", attempts: 1, lockedBy: "w1", lockedUntil: 1100 });
    expect((await backend.reserve(["default"], 1000, 100, "w2"))?.id).toBe(low.id);
    // The delayed one is not due, and the mail queue is not served.
    expect(await backend.reserve(["default"], 1000, 100, "w2")).toBeNull();
    expect(await backend.reserve([], 1000, 100, "w2")).toBeNull();
    expect((await backend.list("running", 10)).map((each) => each.id).sort()).toEqual([high.id, low.id].sort());
    expect(await backend.list("waiting", 1)).toHaveLength(1);

    // Only the holder can finish a job.
    await backend.complete(high.id, "w2");
    expect((await backend.counts()).running).toBe(2);
    await backend.complete(high.id, "w1");
    await backend.release(low.id, "w2", 3000, "busy");
    const [again] = (await backend.list("waiting", 10)).filter((each) => each.id === low.id);
    expect(again).toMatchObject({ state: "waiting", runAt: 3000, error: "busy", attempts: 1, lockedBy: null });
    expect(await backend.counts()).toEqual({ waiting: 3, running: 0, failed: 0 });
    await backend.close();
  });

  test("idempotency keys hold while the job exists", async () => {
    const backend = make();
    const first = await backend.add(job({ key: "welcome:1" }), 0);
    expect(first.created).toBe(true);
    expect(await backend.add(job({ key: "welcome:1" }), 1)).toEqual({ id: first.id, created: false });
    const leased = await backend.reserve(["default"], 1000, 100, "w");
    await backend.complete(leased?.id ?? "", "w");
    expect((await backend.add(job({ key: "welcome:1" }), 2)).created).toBe(true);
    await backend.close();
  });

  test("a lease that runs out puts the job back, or fails it after its last attempt", async () => {
    const backend = make();
    const { id } = await backend.add(job({ maxAttempts: 2 }), 0);
    await backend.reserve(["default"], 1000, 100, "crashed");
    // The lease is still held at 1099.
    expect(await backend.reserve(["default"], 1099, 100, "w")).toBeNull();
    const second = await backend.reserve(["default"], 1100, 100, "w");
    expect(second).toMatchObject({ id, attempts: 2, error: LEASE_EXPIRED, lockedBy: "w" });
    // The second worker crashes too: no attempt is left.
    expect(await backend.reserve(["default"], 1200, 100, "w3")).toBeNull();
    const [failed] = await backend.list("failed", 10);
    expect(failed).toMatchObject({ id, state: "failed", error: LEASE_EXPIRED, failedAt: 1200 });
    // A late answer from the crashed worker changes nothing.
    await backend.fail(id, "crashed", "late", 1300);
    expect((await backend.list("failed", 10))[0]?.error).toBe(LEASE_EXPIRED);
    await backend.close();
  });

  test("failed jobs are listed newest first, retried with fresh attempts, and flushed", async () => {
    const backend = make();
    const ids: string[] = [];
    for (const at of [1, 2, 3]) {
      const { id } = await backend.add(job({ key: `k${String(at)}` }), at);
      ids.push(id);
      await backend.reserve(["default"], 1000 + at, 100, "w");
      await backend.fail(id, "w", `boom ${String(at)}`, 2000 + at);
    }
    expect((await backend.list("failed", 2)).map((each) => each.error)).toEqual(["boom 3", "boom 2"]);
    expect(await backend.counts()).toEqual({ waiting: 0, running: 0, failed: 3 });
    expect(await backend.retryFailed(ids[0] ?? "", 5000)).toBe(1);
    const [retried] = await backend.list("waiting", 10);
    expect(retried).toMatchObject({ id: ids[0], attempts: 0, runAt: 5000, failedAt: null });
    expect(await backend.flushFailed(ids[1] ?? "")).toBe(1);
    expect(await backend.flushFailed("missing")).toBe(0);
    expect(await backend.retryFailed(null, 6000)).toBe(1);
    expect(await backend.counts()).toEqual({ waiting: 2, running: 0, failed: 0 });
    // A flushed job frees its key.
    expect((await backend.add(job({ key: "k2" }), 7)).created).toBe(true);
    await backend.reserve(["default"], 9000, 100, "w");
    expect(await backend.flushFailed(null)).toBe(0);
    expect(await backend.nextRunAt(["nothing"])).toBeNull();
    await backend.close();
  });
});

describe("sqlite backend", () => {
  test("two workers on two connections never lease the same job", async () => {
    const path = join(dir, "two-workers.sqlite");
    const one = sqliteBackend({ path });
    const two = sqliteBackend({ path });
    for (let i = 0; i < 40; i += 1) await one.add(job({ payload: { i } }), i);
    const seen: string[] = [];
    const work = async (backend: QueueBackend, worker: string): Promise<void> => {
      for (;;) {
        const leased = await backend.reserve(["default"], 1000, 60_000, worker);
        if (leased === null) return;
        seen.push(leased.id);
        await Bun.sleep(0);
        await backend.complete(leased.id, worker);
      }
    };
    await Promise.all([work(one, "a"), work(two, "b"), work(one, "c"), work(two, "d")]);
    expect(seen).toHaveLength(40);
    expect(new Set(seen).size).toBe(40);
    expect(await two.counts()).toEqual({ waiting: 0, running: 0, failed: 0 });
    await one.close();
    await two.close();
  });

  test("jobs survive a restart, and an open database is left open", async () => {
    const path = join(dir, "restart.sqlite");
    const before = sqliteBackend({ path });
    const { id } = await before.add(job(), 0);
    await before.close();
    const after = sqliteBackend({ path });
    expect((await after.list("waiting", 10))[0]?.id).toBe(id);
    await after.close();
    const db = new Database(":memory:");
    await sqliteBackend({ path: db }).close();
    expect(db.query("SELECT 1 AS one").get()).toEqual({ one: 1 });
    db.close();
  });
});

describe("redis backend", () => {
  test("keeps keys under its base and takes over a key whose job is gone", async () => {
    const client = fakeRedis();
    const backend = redisBackend({ client, base: "shop" });
    const { id } = await backend.add(job({ key: "once" }), 0);
    await client.send("DEL", [`shop:jobs:job:${id}`]);
    expect((await backend.add(job({ key: "once" }), 1)).created).toBe(true);
    expect(client.commands).not.toContain("EVAL");
    // A record deleted by hand is skipped everywhere.
    await client.send("ZADD", ["shop:jobs:running", "0", "ghost"]);
    await client.send("ZADD", ["shop:jobs:failed", "0", "ghost2"]);
    await client.send("ZADD", ["shop:jobs:delayed:default", "0", "ghost3"]);
    expect((await backend.reserve(["default"], 1000, 100, "w"))?.attempts).toBe(1);
    expect(await backend.retryFailed(null, 0)).toBe(0);
    expect(await backend.flushFailed(null)).toBe(0);
    await backend.complete("ghost4", "w");
    await backend.release("ghost4", "w", 0, "x");
    await backend.fail("ghost4", "w", "x", 0);
    await backend.close();
  });
});
