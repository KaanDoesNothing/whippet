import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import type { Session } from "../../src/index";
import { disabledSession, openSession, sessionConfig, type CookieIO } from "../../src/session/handle";
import { identityFor, sessionIdentity } from "../../src/session/identity";
import { memorySessionStore } from "../../src/session/memory";
import type { ResolvedContext, SessionOptions, SessionStore } from "../../src/session/types";

const SECRET = "s".repeat(32);
const NOW = new Date("2027-01-01T00:00:00Z").getTime();
// Tests store arbitrary JSON objects; the application's Session interface is empty in this program.
const data = (value: object) => value as Session;

afterEach(() => {
  setSystemTime();
});

/** A cookie that remembers what was written to it, like a browser would. */
function fakeCookie(initial?: string) {
  const writes: { value: string; maxAge: number }[] = [];
  let value = initial;
  let removed = 0;
  const io: CookieIO = {
    read: () => value,
    write: (next, maxAge) => {
      value = next;
      writes.push({ value: next, maxAge });
    },
    remove: () => {
      value = undefined;
      removed += 1;
    },
  };
  return {
    io,
    writes,
    get value() {
      return value;
    },
    get removed() {
      return removed;
    },
  };
}

const config = (options: SessionOptions = {}, production = false) =>
  sessionConfig(options, { secret: SECRET, production, loginPath: "/login" });

describe("sessionConfig", () => {
  test("defaults: 8 hours, not rolling, plain cookie name in development", () => {
    const c = config();
    expect(c).toMatchObject({ cookieName: "whippet_session", secure: false, maxAge: 28_800, rolling: false });
  });

  test("production uses Secure and the __Host- prefix", () => {
    expect(config({ cookieName: "sid" }, true)).toMatchObject({ cookieName: "__Host-sid", secure: true });
  });

  test("refuses bad cookie names and durations", () => {
    expect(() => config({ cookieName: "a b" })).toThrow("cookieName");
    expect(() => config({ cookieName: "__Secure-x" })).toThrow('must not start with "__"');
    // Simulates a plain-JavaScript caller passing a wrong duration.
    expect(() => config({ maxAge: "8 hours" as "8h" })).toThrow("whippet: session.maxAge:");
  });
});

for (const [name, options] of [
  ["cookie store", {}],
  ["server store", { store: memorySessionStore() }],
] as const) {
  describe(name, () => {
    test("no cookie: signed out, nothing written", async () => {
      const cookie = fakeCookie();
      const session = await openSession(config(options), cookie.io);
      expect(session.id).toBeNull();
      expect(session.data).toBeNull();
      expect(session.loginPath).toBe("/login");
      expect(cookie.writes).toHaveLength(0);
      expect(cookie.removed).toBe(0);
    });

    test("set, then the next request reads the session", async () => {
      setSystemTime(NOW);
      const c = config(options);
      const cookie = fakeCookie();
      const first = await openSession(c, cookie.io);
      await first.set(data({ userId: 1 }));
      expect(first.data).toEqual(data({ userId: 1 }));
      expect(first.id).toBeString();
      expect(cookie.writes).toEqual([{ value: expect.any(String) as string, maxAge: 28_800 }]);

      const next = await openSession(c, fakeCookie(cookie.value).io);
      expect(next.data).toEqual(data({ userId: 1 }));
      expect(next.id).toBe(first.id);
    });

    test("the public id is not the cookie value", async () => {
      const cookie = fakeCookie();
      const session = await openSession(config(options), cookie.io);
      await session.set(data({ userId: 1 }));
      expect(cookie.value).not.toContain(session.id ?? "missing");
    });

    test("fixation: set() always issues a new id and the old cookie stops working", async () => {
      const c = config(options);
      const cookie = fakeCookie();
      const session = await openSession(c, cookie.io);
      await session.set(data({ userId: 1 }));
      const before = { id: session.id, value: cookie.value };
      const again = await openSession(c, cookie.io);
      await again.set(data({ userId: 2 }));
      expect(again.id).not.toBe(before.id);
      expect(cookie.value).not.toBe(before.value);
      if (options.store) {
        // A server store deletes the old session, so a planted or stolen old cookie is useless.
        expect((await openSession(c, fakeCookie(before.value).io)).data).toBeNull();
      }
    });

    test("regenerate() keeps the data and the expiry under a new id", async () => {
      setSystemTime(NOW);
      const c = config(options);
      const cookie = fakeCookie();
      const session = await openSession(c, cookie.io);
      await session.regenerate(); // No session yet: nothing happens.
      expect(cookie.writes).toHaveLength(0);
      await session.set(data({ userId: 1 }));
      const id = session.id;
      setSystemTime(NOW + 60_000);
      await session.regenerate();
      expect(session.id).not.toBe(id);
      expect(session.data).toEqual(data({ userId: 1 }));
      expect(cookie.writes.at(-1)?.maxAge).toBe(28_800 - 60);
    });

    test("clear() signs out and removes the cookie", async () => {
      const c = config(options);
      const cookie = fakeCookie();
      const session = await openSession(c, cookie.io);
      await session.set(data({ userId: 1 }));
      const value = cookie.value;
      await session.clear();
      expect(session.data).toBeNull();
      expect(session.id).toBeNull();
      expect(cookie.value).toBeUndefined();
      if (options.store) expect((await openSession(c, fakeCookie(value).io)).data).toBeNull();
    });

    test("an expired session is ignored and its cookie removed", async () => {
      setSystemTime(NOW);
      const c = config({ ...options, maxAge: 60 });
      const cookie = fakeCookie();
      await (await openSession(c, cookie.io)).set(data({ userId: 1 }));
      setSystemTime(NOW + 60_000);
      const later = fakeCookie(cookie.value);
      expect((await openSession(c, later.io)).data).toBeNull();
      expect(later.removed).toBe(1);
    });

    test("garbage cookies are ignored and removed", async () => {
      for (const value of ["garbage", "v1.abc", "x".repeat(43)]) {
        const cookie = fakeCookie(value);
        expect((await openSession(config(options), cookie.io)).data).toBeNull();
        expect(cookie.removed).toBe(1);
      }
    });

    test("an empty cookie counts as none", async () => {
      const cookie = fakeCookie("");
      expect((await openSession(config(options), cookie.io)).data).toBeNull();
      expect(cookie.removed).toBe(0);
    });

    test("rolling: renews at most once a minute, extending the expiry", async () => {
      setSystemTime(NOW);
      const c = config({ ...options, rolling: true, maxAge: 600 });
      const cookie = fakeCookie();
      await (await openSession(c, cookie.io)).set(data({ userId: 1 }));
      expect(cookie.writes).toHaveLength(1);

      setSystemTime(NOW + 30_000);
      await openSession(c, cookie.io);
      expect(cookie.writes).toHaveLength(1);

      setSystemTime(NOW + 61_000);
      const renewed = await openSession(c, cookie.io);
      expect(cookie.writes).toHaveLength(2);
      expect(cookie.writes[1]?.maxAge).toBe(600);
      expect(renewed.data).toEqual(data({ userId: 1 }));

      // Past the original expiry, still valid because it was renewed.
      setSystemTime(NOW + 620_000);
      expect((await openSession(c, cookie.io)).data).toEqual(data({ userId: 1 }));
    });

    test("not rolling: the expiry never moves", async () => {
      setSystemTime(NOW);
      const c = config({ ...options, maxAge: 600 });
      const cookie = fakeCookie();
      await (await openSession(c, cookie.io)).set(data({ userId: 1 }));
      setSystemTime(NOW + 300_000);
      await openSession(c, cookie.io);
      expect(cookie.writes).toHaveLength(1);
      setSystemTime(NOW + 600_000);
      expect((await openSession(c, cookie.io)).data).toBeNull();
    });

    test("set() stores JSON: non-JSON values are dropped consistently", async () => {
      const session = await openSession(config(options), fakeCookie().io);
      await session.set(data({ a: 1, b: undefined, f: () => 1, d: new Date(0) }));
      expect(session.data).toEqual(data({ a: 1, d: "1970-01-01T00:00:00.000Z" }));
      // Simulates a plain-JavaScript caller passing a non-object.
      await expect(session.set(null as unknown as Session)).rejects.toThrow("plain object");
      await expect(session.set([])).rejects.toThrow("plain object");
    });
  });
}

describe("cookie store specifics", () => {
  test("rotation: a cookie from the old key is accepted and re-encrypted with the new key", async () => {
    const OLD = "o".repeat(32);
    const cookie = fakeCookie();
    const oldConfig = sessionConfig({}, { secret: OLD, production: false, loginPath: "/login" });
    await (await openSession(oldConfig, cookie.io)).set(data({ userId: 1 }));
    const oldValue = cookie.value;

    const rotated = sessionConfig({}, { secret: [SECRET, OLD], production: false, loginPath: "/login" });
    const session = await openSession(rotated, cookie.io);
    expect(session.data).toEqual(data({ userId: 1 }));
    expect(cookie.value).not.toBe(oldValue);
    // The rewritten cookie opens with the new key alone, so the old key can be retired.
    const newOnly = sessionConfig({}, { secret: SECRET, production: false, loginPath: "/login" });
    expect((await openSession(newOnly, fakeCookie(cookie.value).io)).data).toEqual(data({ userId: 1 }));
  });

  test("a cookie from another secret is rejected", async () => {
    const cookie = fakeCookie();
    const other = sessionConfig({}, { secret: "o".repeat(32), production: false, loginPath: "/login" });
    await (await openSession(other, cookie.io)).set(data({ userId: 1 }));
    expect((await openSession(config(), fakeCookie(cookie.value).io)).data).toBeNull();
  });
});

describe("server store specifics", () => {
  test("the store sees only the token's hash, never the cookie value", async () => {
    const keys: string[] = [];
    const inner = memorySessionStore();
    const store: SessionStore = {
      get: (id) => (keys.push(id), inner.get(id)),
      set: (id, s) => (keys.push(id), inner.set(id, s)),
      delete: (id) => (keys.push(id), inner.delete(id)),
    };
    const cookie = fakeCookie();
    const c = config({ store });
    const session = await openSession(c, cookie.io);
    await session.set(data({ userId: 1 }));
    await openSession(c, cookie.io);
    expect(cookie.value).toMatch(/^[\w-]{43}$/);
    expect(keys).not.toContain(cookie.value);
    expect(new Set(keys)).toEqual(new Set([session.id ?? "missing"]));
  });

  test("an expired record returned by a custom store is ignored", async () => {
    const store: SessionStore = {
      get: () => ({ data: data({ userId: 1 }), expiresAt: Date.now() - 1 }),
      set: () => undefined,
      delete: () => undefined,
    };
    expect((await openSession(config({ store }), fakeCookie("a".repeat(43)).io)).data).toBeNull();
  });

  test("deleting the stored session revokes it at once", async () => {
    const store = memorySessionStore();
    const cookie = fakeCookie();
    const c = config({ store });
    const session = await openSession(c, cookie.io);
    await session.set(data({ userId: 1 }));
    await store.delete(session.id ?? "");
    expect((await openSession(c, cookie.io)).data).toBeNull();
  });
});

describe("disabled sessions", () => {
  test("are signed out and say how to turn sessions on", async () => {
    const session = disabledSession("/signin");
    expect(session.data).toBeNull();
    expect(session.id).toBeNull();
    expect(session.loginPath).toBe("/signin");
    for (const call of [() => session.set(data({})), () => session.clear(), () => session.regenerate()]) {
      await expect(call()).rejects.toThrow("pass a `session` option");
    }
  });
});

describe("identity", () => {
  const ctx = (id: string | null) => ({ session: { ...disabledSession("/login"), id } }) as unknown as ResolvedContext; // Only `session.id` is read.

  test("defaults to the session id, or guest when signed out", () => {
    expect(sessionIdentity(ctx("abc"))).toBe("abc");
    expect(sessionIdentity(ctx(null))).toBe("guest");
    expect(identityFor(undefined, true)(ctx("abc"))).toBe("abc");
  });

  test("the application's option wins; without sessions everyone is guest", () => {
    expect(identityFor(() => "user-1", true)(ctx("abc"))).toBe("user-1");
    expect(identityFor(undefined, false)(ctx("abc"))).toBe("guest");
  });
});
