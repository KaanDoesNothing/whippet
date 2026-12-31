import { describe, expect, setSystemTime, spyOn, test } from "bun:test";
import { Elysia, t } from "elysia";
import {
  Forbidden,
  hashPassword,
  isForbidden,
  rateLimit,
  requireRole,
  requireSession,
  verifyPassword,
} from "../../src/auth";
import { whippet } from "../../src/elysia";
import { isRedirect, type Context, type Session } from "../../src/index";
import { disabledSession } from "../../src/session/handle";
import { memorySessionStore } from "../../src/session/index";
import type { SessionHandle } from "../../src/session/types";

const SECRET = "x".repeat(32);
// These tests read no Context field; see elysia.test.ts.
const emptyContext = (): Context => Object.create(null) as Context;
// Tests store arbitrary JSON objects; the application's Session interface is empty in this program.
const data = (value: object) => value as Session;
const userOf = (session: Session) => (session as { userId?: number }).userId ?? 0; // See `data` above.

/** A signed-in session handle without a cookie behind it. */
function signedIn(value: object | null): SessionHandle & { cleared: boolean } {
  const handle = {
    ...disabledSession("/sign-in"),
    id: value ? "id" : null,
    data: value ? data(value) : null,
    cleared: false,
    clear: () => {
      handle.cleared = true;
      return Promise.resolve();
    },
  };
  return handle;
}

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("requireSession", () => {
  test("returns the data when signed in", () => {
    expect(requireSession({ session: signedIn({ userId: 1 }) })).toEqual(data({ userId: 1 }));
  });

  test("redirects to the login path when signed out", () => {
    const error = thrown(() => requireSession({ session: signedIn(null) }));
    expect(isRedirect(error) && error.location).toBe("/sign-in");
  });
});

describe("requireRole", () => {
  const roles = new Map<number, string>([
    [1, "admin"],
    [2, "staff"],
  ]);
  const loadRole = (session: Session) => roles.get(userOf(session));

  test("passes with the current role, also from a list", async () => {
    expect(await requireRole({ session: signedIn({ userId: 1 }) }, "admin", loadRole)).toEqual(data({ userId: 1 }));
    expect(await requireRole({ session: signedIn({ userId: 2 }) }, ["admin", "staff"], loadRole)).toBeDefined();
  });

  test("reads the current role, not a copy kept in the session", async () => {
    const session = signedIn({ userId: 2, role: "admin" });
    const error: unknown = await requireRole({ session }, "admin", loadRole).catch((e: unknown) => e);
    expect(isForbidden(error)).toBe(true);
    expect(error).toBeInstanceOf(Forbidden);
  });

  test("a role taken away takes effect on the next call", async () => {
    const session = signedIn({ userId: 1 });
    await requireRole({ session }, "admin", loadRole);
    roles.set(1, "staff");
    try {
      const error: unknown = await requireRole({ session }, "admin", loadRole).catch((e: unknown) => e);
      expect(isForbidden(error)).toBe(true);
    } finally {
      roles.set(1, "admin");
    }
  });

  test("a deleted user is signed out and sent to the login path", async () => {
    const session = signedIn({ userId: 99 });
    const error: unknown = await requireRole({ session }, "admin", (s) =>
      Promise.resolve(roles.get(userOf(s)) ?? null),
    ).catch((e: unknown) => e);
    expect(isRedirect(error) && error.location).toBe("/sign-in");
    expect(session.cleared).toBe(true);
  });

  test("signed out: redirects without calling the loader", async () => {
    let called = false;
    const error: unknown = await requireRole({ session: signedIn(null) }, "admin", () => {
      called = true;
      return "admin";
    }).catch((e: unknown) => e);
    expect(isRedirect(error)).toBe(true);
    expect(called).toBe(false);
  });

  test("the plugin answers Forbidden with 403, also in production", async () => {
    for (const production of [false, true]) {
      const res = await new Elysia()
        .use(whippet({ secret: SECRET, context: emptyContext, identity: () => "guest", production }))
        .get("/", () => {
          throw new Forbidden();
        })
        .handle(new Request("http://localhost/"));
      expect(res.status).toBe(403);
      expect(await res.text()).toContain("<h1>Forbidden</h1>");
    }
  });
});

describe("passwords", () => {
  test("hash and verify", async () => {
    const hash = await hashPassword("correct horse");
    expect(hash).toStartWith("$argon2id$");
    expect(hash).not.toContain("correct horse");
    expect(await verifyPassword("correct horse", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  test("an unknown user (null hash) is never valid, but still costs a full verification", async () => {
    const spy = spyOn(Bun.password, "verify");
    try {
      expect(await verifyPassword("anything", null)).toBe(false);
      expect(await verifyPassword("", null)).toBe(false);
      expect(spy).toHaveBeenCalledTimes(2);
      expect(spy.mock.calls[0]?.[1]).toStartWith("$argon2id$");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("rateLimit", () => {
  const NOW = new Date("2027-01-01T00:00:00Z").getTime();

  function limited(key?: (ctx: { body: { email: string } }) => string) {
    return new Elysia().post("/login", () => "ok", {
      body: t.Object({ email: t.String() }),
      beforeHandle: rateLimit<{ body: { email: string } }>({ window: "1m", max: 2, ...(key ? { key } : {}) }),
    });
  }
  const attempt = (server: ReturnType<typeof limited>, email: string) =>
    server.handle(
      new Request("http://localhost/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      }),
    );

  test("allows max requests per window, then answers 429 with Retry-After", async () => {
    setSystemTime(NOW);
    try {
      const server = limited();
      expect((await attempt(server, "a")).status).toBe(200);
      expect((await attempt(server, "a")).status).toBe(200);
      setSystemTime(NOW + 15_000);
      const res = await attempt(server, "a");
      expect(res.status).toBe(429);
      expect(res.headers.get("retry-after")).toBe("45");
      setSystemTime(NOW + 60_000);
      expect((await attempt(server, "a")).status).toBe(200);
    } finally {
      setSystemTime();
    }
  });

  test("counts per key", async () => {
    const server = limited(({ body }) => body.email);
    for (const email of ["a", "a", "b", "b"]) expect((await attempt(server, email)).status).toBe(200);
    expect((await attempt(server, "a")).status).toBe(429);
    expect((await attempt(server, "b")).status).toBe(429);
  });

  test("the default key is the client address", async () => {
    const hook = rateLimit({ window: 60, max: 1 });
    const server = (address: string) => ({ requestIP: () => ({ address }) });
    const request = new Request("http://localhost/");
    expect(await hook({ request, server: server("1.1.1.1") })).toBeUndefined();
    expect((await hook({ request, server: server("1.1.1.1") }))?.status).toBe(429);
    expect(await hook({ request, server: server("2.2.2.2") })).toBeUndefined();
  });

  test("old windows are swept", async () => {
    setSystemTime(NOW);
    try {
      const hook = rateLimit({ window: 60, max: 1, key: ({ request }) => request.url });
      for (let i = 0; i < 100; i += 1)
        await hook({ request: new Request(`http://localhost/${String(i)}`), server: null });
      setSystemTime(NOW + 61_000);
      // The sweep drops all 100 finished windows; the next request starts a fresh count.
      expect(await hook({ request: new Request("http://localhost/0"), server: null })).toBeUndefined();
    } finally {
      setSystemTime();
    }
  });

  test("refuses bad options", () => {
    expect(() => rateLimit({ window: "1m", max: 0 })).toThrow("rateLimit({ max })");
    expect(() => rateLimit({ window: 0, max: 1 })).toThrow("rateLimit({ window })");
  });
});

describe("end to end: sign in with a server store", () => {
  test("requireSession guards a route; signing in and out works", async () => {
    const server = new Elysia()
      .use(
        whippet({ secret: SECRET, context: emptyContext, production: false, session: { store: memorySessionStore() } }),
      )
      .post("/login", async ({ session }) => {
        await session.set(data({ userId: 1 }));
        return "in";
      })
      .get("/account", ({ session }) => `user ${String(userOf(requireSession({ session })))}`);

    const out = await server.handle(new Request("http://localhost/account"));
    expect(out.status).toBe(303);
    expect(out.headers.get("location")).toBe("/login");

    const login = await server.handle(new Request("http://localhost/login", { method: "POST" }));
    const cookie = login.headers.getSetCookie()[0]?.split(";")[0] ?? "";
    const res = await server.handle(new Request("http://localhost/account", { headers: { cookie } }));
    expect(await res.text()).toBe("user 1");
  });
});
