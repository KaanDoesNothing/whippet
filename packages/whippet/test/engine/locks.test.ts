/**
 * Locks and shared counters (decisions 0701 to 0705): every lock-capable driver runs the same contract. Redis runs
 * against a double of the commands it sends, and Redis and Postgres against real servers when
 * `WHIPPET_TEST_REDIS_URL` and `WHIPPET_TEST_POSTGRES_URL` name them.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rateLimit } from "../../src/auth";
import { windowCounter } from "../../src/storage/counter";
import type { StorageDriver } from "../../src/storage/driver";
import { fsDriver } from "../../src/storage/fs";
import { acquireLock, lock } from "../../src/storage/lock";
import { memoryDriver } from "../../src/storage/memory";
import { advisoryKey, postgresDriver } from "../../src/storage/postgres";
import { redisDriver, RELEASE_SCRIPT, RENEW_SCRIPT, type RedisLike } from "../../src/storage/redis";
import { configureStorage } from "../../src/storage/registry";
import { sqliteDriver } from "../../src/storage/sqlite";
import { createStorage, type RootStorage } from "../../src/storage/storage";
import { storageFromConfig } from "../../src/storage/config";

const temp = mkdtempSync(join(tmpdir(), "whippet-locks-"));
afterAll(() => {
  configureStorage(null);
  rmSync(temp, { recursive: true, force: true });
});

/** A Redis double with the commands of locks and counters, and PX expiry. */
function fakeRedis(): RedisLike {
  const data = new Map<string, { value: string; at?: number }>();
  const live = (key: string) => {
    const entry = data.get(key);
    if (entry?.at !== undefined && entry.at <= Date.now()) data.delete(key);
    return data.get(key);
  };
  const run = (command: string, args: string[]): unknown => {
    const [key = ""] = args;
    switch (command) {
      case "SET": {
        if (args.includes("NX") && live(key) !== undefined) return null;
        const px = args.indexOf("PX");
        data.set(
          key,
          px < 0 ? { value: args[1] ?? "" } : { value: args[1] ?? "", at: Date.now() + Number(args[px + 1]) },
        );
        return "OK";
      }
      case "GET":
        return live(key)?.value ?? null;
      case "INCR": {
        const entry = live(key);
        const value = String(Number(entry?.value ?? "0") + 1);
        data.set(key, entry?.at === undefined ? { value } : { value, at: entry.at });
        return Number(value);
      }
      case "PEXPIRE": {
        const entry = live(key);
        if (entry === undefined) return 0;
        data.set(key, { value: entry.value, at: Date.now() + Number(args[1]) });
        return 1;
      }
      case "PTTL": {
        const entry = live(key);
        if (entry === undefined) return -2;
        return entry.at === undefined ? -1 : entry.at - Date.now();
      }
      case "EVAL": {
        const [script, , name = "", token, ms] = args;
        if (live(name)?.value !== token) return 0;
        if (script === RELEASE_SCRIPT) return data.delete(name) ? 1 : 0;
        if (script === RENEW_SCRIPT) return run("PEXPIRE", [name, ms ?? "0"]);
        throw new Error("unknown script");
      }
      default:
        throw new Error(`unexpected ${command}`);
    }
  };
  return { send: (command, args) => Promise.resolve(run(command, args)) };
}

type Make = () => { readonly one: RootStorage; readonly two: RootStorage };

/** Two storages over one backing store, as two processes see it. */
const shared = (make: () => StorageDriver): Make => {
  return () => ({ one: createStorage({ "": make() }), two: createStorage({ "": make() }) });
};

const backends: [string, Make][] = [
  [
    "memory",
    () => {
      const store = createStorage({ "": memoryDriver() });
      return { one: store, two: store };
    },
  ],
  [
    "sqlite",
    () => {
      const file = join(temp, `${crypto.randomUUID()}.sqlite`);
      return shared(() => sqliteDriver({ path: file }))();
    },
  ],
  [
    "redis (double)",
    () => {
      const client = fakeRedis();
      const base = `t${crypto.randomUUID()}`;
      return shared(() => redisDriver({ client, base }))();
    },
  ],
];
const redisUrl = Bun.env.WHIPPET_TEST_REDIS_URL;
if (redisUrl !== undefined && redisUrl !== "") {
  const base = `whippet-test-${crypto.randomUUID()}`;
  backends.push(["redis (server)", shared(() => redisDriver({ url: redisUrl, base }))]);
} else {
  test.skip("redis (server): set WHIPPET_TEST_REDIS_URL to run locks against a real Redis", () => undefined);
}
const postgresUrl = Bun.env.WHIPPET_TEST_POSTGRES_URL;
if (postgresUrl !== undefined && postgresUrl !== "") {
  const table = `whippet_test_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  backends.push(["postgres (server)", shared(() => postgresDriver({ url: postgresUrl, table }))]);
} else {
  test.skip("postgres (server): set WHIPPET_TEST_POSTGRES_URL to run locks against a real Postgres", () => undefined);
}

describe.each(backends)("%s locks", (_name, make) => {
  test("one holder at a time, across both storages; released after fn, also when it throws", async () => {
    const { one, two } = make();
    let inside = 0;
    let most = 0;
    const work = (store: RootStorage) =>
      lock(
        "report",
        async () => {
          inside += 1;
          most = Math.max(most, inside);
          await Bun.sleep(30);
          inside -= 1;
          return "done";
        },
        { storage: store, wait: 5 },
      );
    const results = await Promise.all([work(one), work(two), work(one), work(two)]);
    expect(most).toBe(1);
    expect(results.every((result) => result.acquired && result.value === "done")).toBe(true);

    await expect(lock("report", () => Promise.reject(new Error("boom")), { storage: two })).rejects.toThrow("boom");
    await Bun.sleep(10);
    expect((await lock("report", () => 1, { storage: one })).acquired).toBe(true);
    await one.close();
    await two.close();
  });

  test("a held lock is refused without waiting, and fences grow", async () => {
    const { one, two } = make();
    const first = await acquireLock("fenced", { storage: one });
    expect(first).not.toBeNull();
    expect((await lock("fenced", () => 1, { storage: two })).acquired).toBe(false);
    await first?.release();
    const second = await acquireLock("fenced", { storage: two });
    expect(second?.fence ?? 0).toBeGreaterThan(first?.fence ?? 0);
    expect(second?.signal.aborted).toBe(false);
    await second?.release();
    await one.close();
    await two.close();
  });
});

describe.each(backends.filter(([name]) => !name.startsWith("postgres")))("%s lock expiry", (_name, make) => {
  test("a holder that stops renewing loses the lock after its ttl", async () => {
    const { one, two } = make();
    const stale = await acquireLock("expiring", { storage: one, ttl: 1 });
    stale?.stopRenewing();
    expect(await acquireLock("expiring", { storage: two })).toBeNull();
    await Bun.sleep(1100);
    const next = await acquireLock("expiring", { storage: two, ttl: 1 });
    expect(next).not.toBeNull();
    // The stale holder's release does not free the new holder's lock.
    await stale?.release();
    expect(await acquireLock("expiring", { storage: one })).toBeNull();
    // Renewals keep the lock past its ttl.
    await Bun.sleep(1200);
    expect(await acquireLock("expiring", { storage: one })).toBeNull();
    await next?.release();
    await one.close();
    await two.close();
  });
});

describe.each(backends.filter(([name]) => name !== "memory"))("%s counters", (_name, make) => {
  test("count in fixed windows, together across both storages", async () => {
    const { one, two } = make();
    const name = `c${crypto.randomUUID().slice(0, 8)}`;
    const hitOne = windowCounter(name, 1000, () => one);
    const hitTwo = windowCounter(name, 1000, () => two);
    expect((await hitOne("ip:1")).count).toBe(1);
    expect((await hitTwo("ip:1")).count).toBe(2);
    const third = await hitOne("ip:1");
    expect(third.count).toBe(3);
    expect(third.resetAt).toBeGreaterThan(Date.now());
    expect(third.resetAt).toBeLessThanOrEqual(Date.now() + 1000);
    expect((await hitTwo("ip:2")).count).toBe(1);
    await Bun.sleep(1050);
    expect((await hitTwo("ip:1")).count).toBe(1);
    await one.close();
    await two.close();
  });
});

describe("locks", () => {
  test("wait polls until the holder lets go", async () => {
    const store = createStorage({ "": memoryDriver() });
    const held = await acquireLock("slow", { storage: store });
    setTimeout(() => void held?.release(), 60);
    const started = Date.now();
    const result = await lock("slow", () => "mine", { storage: store, wait: 2 });
    expect(result).toEqual({ acquired: true, value: "mine" });
    expect(Date.now() - started).toBeGreaterThanOrEqual(50);
  });

  test("a lost lock aborts the signal", async () => {
    const driver = memoryDriver();
    const lossy: StorageDriver = {
      ...driver,
      acquire: async (key, ttl) => {
        const lease = await driver.acquire?.(key, ttl);
        return lease === null || lease === undefined ? null : { ...lease, renew: () => Promise.resolve(false) };
      },
    };
    const store = createStorage({ "": lossy });
    const result = await lock(
      "lossy",
      async ({ signal }) => {
        await Bun.sleep(450);
        return signal.aborted;
      },
      { storage: store, ttl: 1 },
    );
    expect(result).toEqual({ acquired: true, value: true });

    const failing: StorageDriver = {
      ...driver,
      acquire: async (key, ttl) => {
        const lease = await driver.acquire?.(key, ttl);
        return lease === null || lease === undefined
          ? null
          : {
              ...lease,
              renew: () => Promise.reject(new Error("down")),
              release: () => Promise.reject(new Error("down")),
            };
      },
    };
    const broken = await lock(
      "failing",
      async ({ signal }) => {
        await Bun.sleep(450);
        return signal.aborted;
      },
      { storage: createStorage({ "": failing }), ttl: 1 },
    );
    expect(broken).toEqual({ acquired: true, value: true });
  });

  test("a renewal that throws, as SQLite does once closed, aborts the signal and stops renewing", async () => {
    const driver = memoryDriver();
    let renewals = 0;
    const throwing: StorageDriver = {
      ...driver,
      acquire: async (key, ttl) => {
        const lease = await driver.acquire?.(key, ttl);
        return lease === null || lease === undefined
          ? null
          : {
              ...lease,
              renew: () => {
                renewals += 1;
                throw new Error("Database has closed");
              },
            };
      },
    };
    const held = await acquireLock("throwing", { storage: createStorage({ "": throwing }), ttl: 1 });
    const aborted = new Promise<unknown>((done) => {
      held?.signal.addEventListener("abort", () => {
        done(held.signal.reason);
      });
    });
    expect(await aborted).toEqual(new Error("Database has closed"));
    // Two more renewal periods pass without another attempt.
    await Bun.sleep(700);
    expect(renewals).toBe(1);
    await held?.release();
  });

  test("checks names, ttl, and drivers that cannot lock", async () => {
    const store = createStorage({ "": memoryDriver() });
    await expect(lock("", () => 1, { storage: store })).rejects.toThrow("a lock name is 1 to 200 characters");
    await expect(lock("x", () => 1, { storage: store, ttl: 0 })).rejects.toThrow("use at least one second");
    const files = createStorage({ "": fsDriver({ base: join(temp, "fs") }) });
    await expect(lock("x", () => 1, { storage: files })).rejects.toThrow(
      'the fs driver cannot hold locks. Mount a "memory", "sqlite", "redis" or "postgres" driver at "locks"',
    );
    const mounted = createStorage({ "": fsDriver({ base: join(temp, "fs2") }), locks: memoryDriver() });
    expect((await lock("x", () => 1, { storage: mounted })).acquired).toBe(true);
  });

  test("uses the app's storage by default", async () => {
    configureStorage(createStorage({ "": memoryDriver() }));
    expect(await lock("default", () => 2)).toEqual({ acquired: true, value: 2 });
  });
});

describe("shared counters", () => {
  test("rateLimit counts across two storages sharing SQLite, per route", async () => {
    const file = join(temp, "limits.sqlite");
    const one = createStorage({ "": sqliteDriver({ path: file }) });
    const two = createStorage({ "": sqliteDriver({ path: file }) });
    const limit = rateLimit<{ route: string }>({ window: 60, max: 2, key: () => "203.0.113.7" });
    const ctx = { request: new Request("http://localhost/login"), server: null, route: "/login" };
    configureStorage(one);
    expect(await limit(ctx)).toBeUndefined();
    configureStorage(two);
    expect(await limit(ctx)).toBeUndefined();
    const refused = await limit(ctx);
    expect(refused?.status).toBe(429);
    expect(Number(refused?.headers.get("retry-after"))).toBeGreaterThan(0);
    // Another route keeps its own count.
    expect(await limit({ ...ctx, route: "/sign-up" })).toBeUndefined();
    configureStorage(null);
    await one.close();
    await two.close();
  });

  test("falls back to this process when the shared storage fails", async () => {
    const failing: StorageDriver = {
      ...memoryDriver(),
      shared: true,
      increment: () => Promise.reject(new Error("down")),
    };
    const store = createStorage({ "": failing });
    const hit = windowCounter("failing", 1000, () => store);
    expect((await hit("a")).count).toBe(1);
    expect((await hit("a")).count).toBe(2);
  });

  test("a memory driver counts per counter, as before", async () => {
    const store = createStorage({ "": memoryDriver() });
    expect((await windowCounter("a", 1000, () => store)("k")).count).toBe(1);
    expect((await windowCounter("a", 1000, () => store)("k")).count).toBe(1);
  });
});

describe("drivers", () => {
  test("the postgres mount and its checks", () => {
    expect(() => postgresDriver({ url: "postgres://x", table: "no-dash" })).toThrow("must be letters");
    const saved = Bun.env.DATABASE_URL;
    delete Bun.env.DATABASE_URL;
    expect(() => postgresDriver()).toThrow("needs `url` or DATABASE_URL");
    if (saved !== undefined) Bun.env.DATABASE_URL = saved;
    const store = storageFromConfig(
      { data: { driver: "postgres", url: "postgres://localhost:1/x", table: "t" } },
      temp,
    );
    expect(store.mounts.find((mount) => mount.base === "data")?.driver).toBe("postgres");
    expect(() => storageFromConfig({ x: { driver: "nope" } as never }, temp)).toThrow(
      'Use "memory", "fs", "sqlite", "redis" or "postgres".',
    );
    expect(advisoryKey("locks:report")).toMatch(/^-?\d+$/);
    expect(advisoryKey("a")).not.toBe(advisoryKey("b"));
  });
});

describe.each(backends.filter(([name]) => name.startsWith("postgres")))("%s driver contract", (_name, make) => {
  test("get, set, expiry, keys and clear", async () => {
    const { one } = make();
    await one.set("a:b", { x: 1 });
    await one.set("a:c", 2, { maxAge: 1 });
    expect(await one.get("a:b")).toEqual({ x: 1 });
    expect(await one.has("a:c")).toBe(true);
    expect(await one.keys("a")).toEqual(["a:b", "a:c"]);
    await Bun.sleep(1050);
    expect(await one.get("a:c")).toBeNull();
    expect(await one.keys("a")).toEqual(["a:b"]);
    await one.remove("a:b");
    expect(await one.has("a:b")).toBe(false);
    await one.set("p%_:1", 1);
    await one.set("pq:1", 1);
    await one.clear("p%_");
    expect(await one.keys("")).toEqual(["pq:1"]);
    await one.clear();
    await one.close();
  });
});
