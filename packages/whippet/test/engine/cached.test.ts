/**
 * `cached()`, `invalidate()` and the cache core (decisions 0406 and 0407): coalescing, stale-while-revalidate,
 * keys, varies, the per-visitor bypass and stored responses.
 */
import { afterAll, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { cached, cachedValue, invalidate, requestKey } from "../../src/storage/cached";
import { memoryDriver } from "../../src/storage/memory";
import { configureStorage, storage } from "../../src/storage/registry";
import { isStorable, isStoredResponse, restoreResponse, storeResponse } from "../../src/storage/response";
import { createStorage, type Storage } from "../../src/storage/storage";

let previous: ReturnType<typeof configureStorage> = null;
beforeEach(() => {
  previous ??= configureStorage(createStorage({ "": memoryDriver() }));
  configureStorage(createStorage({ "": memoryDriver() }));
});
afterAll(() => {
  setSystemTime();
  configureStorage(previous);
});

describe("cached()", () => {
  test("computes once per key, however many callers arrive together", async () => {
    let calls = 0;
    const slow = cached(
      async (id: number) => {
        calls += 1;
        await Bun.sleep(10);
        return { id, calls };
      },
      { name: "slow" },
    );
    const results = await Promise.all([slow(1), slow(1), slow(1), slow(2)]);
    expect(calls).toBe(2);
    expect(results[0]).toEqual(results[2]);
    expect(await slow(1)).toEqual(results[0]);
    expect(calls).toBe(2);
  });

  test("serves stale while revalidating, and recomputes when swr is off", async () => {
    const now = Date.now();
    setSystemTime(now);
    let version = 0;
    const read = cached(() => ++version, { name: "version", maxAge: 10 });
    const strict = cached(() => ++version, { name: "strict", maxAge: 10, swr: false });
    expect(await read()).toBe(1);
    expect(await strict()).toBe(2);
    setSystemTime(now + 11_000);
    expect(await read()).toBe(1);
    await Bun.sleep(5);
    expect(await read()).toBe(3);
    expect(await strict()).toBe(4);
    setSystemTime();
  });

  test("staleMaxAge limits how old a stale answer may be", async () => {
    const now = Date.now();
    setSystemTime(now);
    let n = 0;
    const read = cached(() => ++n, { name: "limited", maxAge: 10, staleMaxAge: "1m" });
    await read();
    setSystemTime(now + 120_000);
    expect(await read()).toBe(2);
    setSystemTime();
  });

  test("keys: the key option, JSON arguments, and an error for arguments that are not JSON", async () => {
    let n = 0;
    const byKey = cached((user: { id: string }) => ({ n: ++n, id: user.id }), { name: "user", key: (user) => user.id });
    await byKey({ id: "a" });
    expect(await storage("cache").keys()).toEqual(["functions:user:a"]);
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const bad = cached((value: unknown) => value, { name: "bad" });
    await expect(bad(circular)).rejects.toThrow("Pass a `key` option");
    expect(() => cached(() => 1)).toThrow("needs a `name`");
  });

  test("requests: keyed by path, query and varies; personal requests are never cached", async () => {
    let n = 0;
    const handler = cached(
      ({ request }: { request: Request }) => ({ n: ++n, lang: request.headers.get("accept-language") }),
      {
        name: "api",
        varies: ["accept-language"],
      },
    );
    const call = (path: string, headers: Record<string, string> = {}) =>
      handler({ request: new Request(`http://x${path}`, { headers }) });
    expect(await call("/a?y=1&x=2")).toEqual(await call("/a?x=2&y=1"));
    expect((await call("/a", { "accept-language": "de" })).lang).toBe("de");
    expect((await call("/a", { "accept-language": "fr" })).lang).toBe("fr");
    const first = await call("/p", { cookie: "s=1" });
    const second = await call("/p", { cookie: "s=1" });
    expect(second.n).toBe(first.n + 1);
    const auth = await call("/p", { authorization: "Bearer x" });
    expect(auth.n).toBe(second.n + 1);
    expect(requestKey(new Request("http://x/a?b=2&a=1"), [])).toBe("GET /a?a=1&b=2");
  });

  test("varies: cookie caches per visitor", async () => {
    let n = 0;
    const handler = cached((request: Request) => ({ n: ++n, cookie: request.headers.get("cookie") }), {
      name: "per-visitor",
      varies: ["cookie"],
    });
    const a = await handler(new Request("http://x/", { headers: { cookie: "s=a" } }));
    expect(await handler(new Request("http://x/", { headers: { cookie: "s=a" } }))).toEqual(a);
    expect((await handler(new Request("http://x/", { headers: { cookie: "s=b" } }))).cookie).toBe("s=b");
  });

  test("responses are stored with their status, headers and body; Set-Cookie ones never", async () => {
    let n = 0;
    const json = cached(() => Response.json({ n: ++n }, { headers: { "x-a": "1" } }), { name: "json" });
    const first = await json();
    const second = await json();
    expect(await second.json()).toEqual(await first.json());
    expect(second.headers.get("x-a")).toBe("1");
    const binary = cached(() => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } }), {
      name: "binary",
    });
    await binary();
    expect(new Uint8Array(await (await binary()).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    const cookie = cached(() => new Response(String(++n), { headers: { "set-cookie": "a=1" } }), { name: "cookie" });
    expect(await (await cookie()).text()).not.toBe(await (await cookie()).text());
  });

  test("bypass and shouldStore", async () => {
    let n = 0;
    const fn = cached((skip: boolean) => ({ skip, n: ++n }), {
      name: "bypass",
      bypass: (skip) => skip,
      shouldStore: (value) => Reflect.get(Object(value), "n") !== 2,
    });
    expect((await fn(true)).n).toBe(1);
    expect((await fn(false)).n).toBe(2);
    expect((await fn(false)).n).toBe(3);
    expect((await fn(false)).n).toBe(3);
  });

  test("invalidate: one entry, a whole function, by name, and pages", async () => {
    let n = 0;
    const fn = cached((id: string) => `${id}${String(++n)}`, { name: "items" });
    await fn("a");
    await fn("b");
    await fn.invalidate("a");
    expect(await fn("a")).toBe("a3");
    expect(await fn("b")).toBe("b2");
    await fn.invalidate();
    expect(await fn("b")).toBe("b4");
    const keyed = cached((id: string) => `${id}${String(++n)}`, { name: "keyed", key: (id) => id });
    await keyed("x");
    await invalidate("keyed", "x");
    expect(await keyed("x")).toBe(`x${String(n)}`);
    await invalidate("keyed");
    await storage("cache").set("pages:p:1", 1);
    await invalidate("pages");
    expect(await storage("cache").keys()).not.toContain("pages:p:1");
  });
});

describe("cachedValue()", () => {
  test("a failing storage is logged and the value computed anyway", async () => {
    const errors: unknown[] = [];
    const broken: Storage = {
      ...createStorage({ "": memoryDriver() }),
      get: () => Promise.reject(new Error("down")),
    };
    const result = await cachedValue(broken, "k", () => Promise.resolve(1), {
      maxAge: 1,
      swr: true,
      staleMaxAge: null,
      log: (error) => errors.push(error),
    });
    expect(result).toEqual({ value: 1, state: "miss" });
    expect(errors).toHaveLength(1);
  });

  test("a failing write is logged; a failing background refresh keeps the stale value", async () => {
    const errors: unknown[] = [];
    const store = createStorage({ "": memoryDriver() });
    const unwritable: Storage = { ...store, set: () => Promise.reject(new Error("full")) };
    const options = { maxAge: 1, swr: true, staleMaxAge: null, log: (error: unknown) => errors.push(error) };
    await cachedValue(unwritable, "k", () => Promise.resolve(1), options);
    expect(errors).toHaveLength(1);
    const now = Date.now();
    setSystemTime(now);
    await cachedValue(store, "k", () => Promise.resolve(1), options);
    setSystemTime(now + 5000);
    const stale = await cachedValue(store, "k", () => Promise.reject(new Error("boom")), options);
    expect(stale).toEqual({ value: 1, state: "stale" });
    await Bun.sleep(5);
    expect(errors).toHaveLength(2);
    setSystemTime();
  });

  test("entries without maxAge never go stale", async () => {
    const store = createStorage({ "": memoryDriver() });
    const options = { maxAge: null, swr: true, staleMaxAge: null };
    await cachedValue(store, "k", () => Promise.resolve("a"), options);
    expect(await cachedValue(store, "k", () => Promise.resolve("b"), options)).toEqual({ value: "a", state: "hit" });
  });
});

describe("stored responses", () => {
  test("only storable responses, without per-request headers", async () => {
    expect(isStorable(new Response("x", { status: 404 }))).toBe(false);
    expect(isStorable(new Response("x", { headers: { "cache-control": "private" } }))).toBe(false);
    const stored = await storeResponse(new Response("hi", { headers: { "content-type": "text/plain", date: "x" } }));
    expect(stored.headers.map(([name]) => name)).toEqual(["content-type"]);
    expect(isStoredResponse(stored)).toBe(true);
    expect(isStoredResponse({ status: 1 })).toBe(false);
    expect(await restoreResponse(stored).text()).toBe("hi");
  });
});
