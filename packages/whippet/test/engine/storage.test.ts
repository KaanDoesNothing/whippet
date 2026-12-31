/**
 * The storage layer and its drivers (decisions 0400 to 0405, 0408). Every driver runs the same contract; Redis
 * runs against a test double of the commands it sends, and against a real server when `WHIPPET_TEST_REDIS_URL`
 * names one.
 */
import { afterAll, describe, expect, setSystemTime, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeKey, normalizePrefix, type StorageDriver } from "../../src/storage/driver";
import { decodeSegment, encodeSegment, fsDriver } from "../../src/storage/fs";
import { memoryDriver } from "../../src/storage/memory";
import { redisDriver, type RedisLike } from "../../src/storage/redis";
import { sqliteDriver } from "../../src/storage/sqlite";
import { createStorage } from "../../src/storage/storage";
import { storageFromConfig } from "../../src/storage/config";
import { configureStorage, storage } from "../../src/storage/registry";
import { storageSessionStore } from "../../src/storage/session-store";

const temp = mkdtempSync(join(tmpdir(), "whippet-storage-"));
afterAll(() => {
  setSystemTime();
  rmSync(temp, { recursive: true, force: true });
});

/** A Redis double: the commands the driver sends, over a Map, with PXAT expiry. */
function fakeRedis(): RedisLike & { readonly data: Map<string, { value: string; at?: number }> } {
  const data = new Map<string, { value: string; at?: number }>();
  const live = (key: string) => {
    const entry = data.get(key);
    if (entry?.at !== undefined && entry.at <= Date.now()) data.delete(key);
    return data.get(key);
  };
  return {
    data,
    send(command, args) {
      const [key = ""] = args;
      switch (command) {
        case "GET":
          return Promise.resolve(live(key)?.value ?? null);
        case "SET":
          data.set(key, args[2] === "PXAT" ? { value: args[1] ?? "", at: Number(args[3]) } : { value: args[1] ?? "" });
          return Promise.resolve("OK");
        case "EXISTS":
          return Promise.resolve(live(key) === undefined ? 0 : 1);
        case "DEL":
          for (const name of args) data.delete(name);
          return Promise.resolve(args.length);
        case "SCAN": {
          const pattern = args[2] ?? "";
          const prefix = pattern.slice(0, -1).replace(/\\(.)/g, "$1");
          const keys = [...data.keys()].filter((name) => name.startsWith(prefix) && live(name) !== undefined);
          // Two pages, so the driver follows the cursor.
          return Promise.resolve(args[0] === "0" ? ["7", keys.slice(0, 1)] : ["0", keys.slice(1)]);
        }
        default:
          return Promise.reject(new Error(`unexpected ${command}`));
      }
    },
  };
}

const drivers: [string, () => StorageDriver][] = [
  ["memory", () => memoryDriver()],
  ["fs", () => fsDriver({ base: mkdtempSync(join(temp, "fs-")) })],
  ["sqlite", () => sqliteDriver({ path: ":memory:" })],
  ["redis (double)", () => redisDriver({ client: fakeRedis(), base: "t" })],
];
const redisUrl = Bun.env.WHIPPET_TEST_REDIS_URL;
if (redisUrl !== undefined && redisUrl !== "") {
  drivers.push(["redis (server)", () => redisDriver({ url: redisUrl, base: `whippet-test-${crypto.randomUUID()}` })]);
} else {
  test.skip("redis (server): set WHIPPET_TEST_REDIS_URL to run the driver against a real Redis", () => undefined);
}

describe.each(drivers)("%s driver", (name, make) => {
  test("get, set, has, remove", async () => {
    const store = createStorage({ "": make() });
    expect(await store.get("a")).toBeNull();
    await store.set("a", { n: 1, list: [true, null, "x"] });
    expect(await store.get<{ n: number; list: unknown[] }>("a")).toEqual({ n: 1, list: [true, null, "x"] });
    expect(await store.has("a")).toBe(true);
    await store.remove("a");
    expect(await store.has("a")).toBe(false);
    await store.close();
  });

  test("keys and clear by prefix, with odd characters in keys", async () => {
    const store = createStorage({ "": make() });
    await store.set("users:Anna", 1);
    await store.set("users:bo b/x", 2);
    await store.set("users:100%_*", 3);
    await store.set("posts:1", 4);
    await store.set("users", 0);
    expect(await store.keys("users")).toEqual(["users:100%_*", "users:Anna", "users:bo b:x"]);
    expect(await store.keys()).toEqual(["posts:1", "users", "users:100%_*", "users:Anna", "users:bo b:x"]);
    await store.clear("users");
    expect(await store.keys()).toEqual(["posts:1", "users"]);
    await store.clear();
    expect(await store.keys()).toEqual([]);
    await store.close();
  });

  test("maxAge: values expire", async () => {
    // A real Redis server expires keys by its own clock, which a faked system time cannot move.
    if (name === "redis (server)") return expireOnRealClock(make);
    const store = createStorage({ "": make() });
    const now = Date.now();
    setSystemTime(now);
    await store.set("short", "x", { maxAge: 2 });
    await store.set("long", "y", { maxAge: "1h" });
    setSystemTime(now + 3000);
    expect(await store.get("short")).toBeNull();
    expect(await store.has("short")).toBe(false);
    expect(await store.keys()).toEqual(["long"]);
    setSystemTime();
    await store.close();
  });
});

/** The maxAge test for drivers whose expiry runs on a server's clock: a one-second maxAge, then a real wait. */
async function expireOnRealClock(make: () => StorageDriver): Promise<void> {
  const store = createStorage({ "": make() });
  await store.set("short", "x", { maxAge: 1 });
  await store.set("long", "y", { maxAge: "1h" });
  await Bun.sleep(1200);
  expect(await store.get("short")).toBeNull();
  expect(await store.has("short")).toBe(false);
  expect(await store.keys()).toEqual(["long"]);
  await store.close();
}

describe("storage", () => {
  test("keys normalize, and values must be JSON", async () => {
    expect(normalizeKey("/a//b\\c:")).toBe("a:b:c");
    expect(normalizePrefix("")).toBe("");
    const store = createStorage({ "": memoryDriver() });
    await store.set("a/b", 1);
    expect(await store.get("a:b")).toBe(1);
    await expect(store.set("f", () => 1)).rejects.toThrow("is not JSON");
    await expect(store.set("u", undefined)).rejects.toThrow("is not JSON");
    await expect(store.get(":/")).rejects.toThrow("is not a key");
    await expect(store.set("t", 1, { maxAge: "soon" as never })).rejects.toThrow("is not a duration");
  });

  test("mounts route keys to drivers and list across them", async () => {
    const root = memoryDriver();
    const cache = memoryDriver();
    const store = createStorage({ "": root, cache });
    await store.set("cache:a", 1);
    await store.set("data:b", 2);
    expect(await cache.keys("")).toEqual(["a"]);
    expect(await root.keys("")).toEqual(["data:b"]);
    // A key written to the parent before the mount existed stays hidden behind the mount.
    await root.set("cache:old", "1");
    expect(await store.keys()).toEqual(["cache:a", "data:b"]);
    expect(await store.at("cache").keys()).toEqual(["a"]);
    expect(await store.at("cache").get("a")).toBe(1);
    await store.at("cache").clear();
    expect(await cache.keys("")).toEqual([]);
    expect(store.mounts).toEqual([
      { base: "cache", driver: "memory" },
      { base: "", driver: "memory" },
    ]);
    const bare = createStorage({ cache });
    await expect(bare.set("x", 1)).rejects.toThrow("no driver is mounted");
  });

  test("the memory driver evicts the least recently used entry", async () => {
    const store = createStorage({ "": memoryDriver({ max: 2 }) });
    await store.set("a", 1);
    await store.set("b", 2);
    await store.get("a");
    await store.set("c", 3);
    expect(await store.keys()).toEqual(["a", "c"]);
    expect(() => memoryDriver({ max: 0 })).toThrow("positive whole number");
  });

  test("the fs driver keeps every file under its base, whatever the key", async () => {
    const base = mkdtempSync(join(temp, "safe-"));
    const store = createStorage({ "": fsDriver({ base }) });
    for (const key of ["..", "../../etc/passwd", "C:\\Windows", "con", "NUL", "a b", "A"]) await store.set(key, key);
    expect(readdirSync(base).every((name) => /^[a-z0-9_-]+(?:\.v)?$/.test(name))).toBe(true);
    expect(existsSync(join(temp, "etc"))).toBe(false);
    expect(await store.get("../../etc/passwd")).toBe("../../etc/passwd");
    expect(await store.get("a")).toBeNull();
    expect(encodeSegment("con")).toBe("_63on");
    expect(encodeSegment("..")).toBe("_2e_2e");
    expect(decodeSegment(encodeSegment("Grüße ü"))).toBe("Grüße ü");
    expect(decodeSegment("Bad")).toBeNull();
  });

  test("the sqlite driver works on a database the app owns, and checks its table name", async () => {
    const db = new Database(":memory:");
    const store = createStorage({ "": sqliteDriver({ path: db, table: "kv" }) });
    await store.set("x", 1);
    await store.close();
    expect(db.query("SELECT count(*) AS n FROM kv").get()).toEqual({ n: 1 });
    expect(() => sqliteDriver({ path: db, table: "kv; drop" })).toThrow("letters, digits");
    const file = sqliteDriver({ path: join(temp, "deep", "db.sqlite") });
    await file.set("k", "v");
    await file.close?.();
    expect(existsSync(join(temp, "deep", "db.sqlite"))).toBe(true);
  });

  test("the redis driver sends PXAT expiry and its prefix", async () => {
    const client = fakeRedis();
    const store = createStorage({ "": redisDriver({ client }) });
    await store.set("a", 1, { maxAge: 60 });
    const entry = client.data.get("whippet:a");
    expect(entry?.value).toBe("1");
    expect(entry?.at).toBeGreaterThan(Date.now());
    await store.close();
    const broken = redisDriver({ client: { send: () => Promise.resolve("nope") } });
    await expect(broken.keys("")).rejects.toThrow("unexpected SCAN reply");
  });

  test("the storage option builds drivers and checks them", async () => {
    const store = storageFromConfig(
      {
        files: { driver: "fs", base: "files" },
        db: { driver: "sqlite", path: ":memory:", table: "t" },
        mem: { driver: "memory", max: 5 },
        redis: { driver: "redis", base: "x" },
        custom: memoryDriver(),
      },
      temp,
    );
    expect(store.mounts.map((mount) => mount.base).sort()).toEqual(["", "custom", "db", "files", "mem", "redis"]);
    await store.set("files:a", 1);
    expect(existsSync(join(temp, "files", "a.v"))).toBe(true);
    await store.close();
    expect(() => storageFromConfig({ x: { driver: "fs" } as never }, temp)).toThrow("whippet: storage.x: `base`");
    expect(() => storageFromConfig({ x: null as never }, temp)).toThrow("must be an object");
    expect(() => storageFromConfig([] as never, temp)).toThrow("must be an object of mounts");
    expect(storageFromConfig({ "": { driver: "memory" } }, temp).mounts).toEqual([{ base: "", driver: "memory" }]);
  });

  test("storage() is the configured storage, or memory before any app", async () => {
    const previous = configureStorage(null);
    await storage("a").set("b", 1);
    expect(await storage().get("a:b")).toBe(1);
    const own = createStorage({ "": memoryDriver() });
    configureStorage(own);
    expect(storage()).toBe(own);
    configureStorage(previous);
  });

  test("sessions in storage expire with the session", async () => {
    const store = createStorage({ "": memoryDriver() });
    const sessions = storageSessionStore(() => store.at("sessions"));
    await sessions.set("id1", { data: {}, expiresAt: Date.now() + 60_000 });
    expect(await sessions.get("id1")).toMatchObject({ data: {} });
    expect(await store.keys()).toEqual(["sessions:id1"]);
    await sessions.set("old", { data: {}, expiresAt: Date.now() - 1 });
    expect(await sessions.get("old")).toBeNull();
    await sessions.delete("id1");
    expect(await storageSessionStore(store).get("id1")).toBeNull();
  });
});
