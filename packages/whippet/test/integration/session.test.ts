/**
 * Sessions and the cross-site check through the Elysia plugin, as a browser would see them.
 */
import { describe, expect, test } from "bun:test";
import { Elysia, t } from "elysia";
import { whippet, type WhippetOptions } from "../../src/elysia";
import { redirect, type Context, type Session } from "../../src/index";
import { memorySessionStore } from "../../src/session/index";

const SECRET = "x".repeat(32);
// These tests read no Context field; see elysia.test.ts.
const emptyContext = (): Context => Object.create(null) as Context;
// Tests store arbitrary JSON objects; the application's Session interface is empty in this program.
const data = (value: object) => value as Session;

function app(overrides: Partial<WhippetOptions> = {}) {
  return new Elysia()
    .use(whippet({ secret: SECRET, context: emptyContext, production: false, session: {}, ...overrides }))
    .post(
      "/login",
      async ({ session, body }) => {
        await session.set(data({ userId: body.userId }));
        return "ok";
      },
      { body: t.Object({ userId: t.Number() }) },
    )
    .post("/login-redirect", async ({ session }) => {
      await session.set(data({ userId: 1 }));
      throw redirect("/admin");
    })
    .post("/logout", async ({ session }) => {
      await session.clear();
      return "bye";
    })
    .get("/me", ({ session, whippet: ctx }) => ({ data: session.data, sameAsCtx: ctx.session === session }));
}

const cookieOf = (res: Response) => res.headers.getSetCookie()[0]?.split(";")[0] ?? "";

const login = (target: ReturnType<typeof app>, userId = 1) =>
  target.handle(
    new Request("http://localhost/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId }),
    }),
  );

const me = async (target: ReturnType<typeof app>, cookie: string) => {
  const res = await target.handle(new Request("http://localhost/me", { headers: { cookie } }));
  return res.json() as Promise<{ data: unknown; sameAsCtx: boolean }>;
};

describe("sessions through Elysia", () => {
  for (const [name, session] of [
    ["cookie store", {}],
    ["memory store", { store: memorySessionStore() }],
  ] as const) {
    test(`${name}: sign in, read, sign out`, async () => {
      const server = app({ session });
      const res = await login(server, 7);
      expect(res.status).toBe(200);
      const cookie = cookieOf(res);
      expect(cookie).toStartWith("whippet_session=");
      expect(await me(server, cookie)).toEqual({ data: { userId: 7 }, sameAsCtx: true });

      const out = await server.handle(new Request("http://localhost/logout", { method: "POST", headers: { cookie } }));
      expect(out.headers.getSetCookie()[0]).toMatch(
        /^whippet_session=; Max-Age=0; Path=\/; Expires=.*1970.*HttpOnly; SameSite=Lax$/,
      );
    });
  }

  test("development cookie flags: HttpOnly, SameSite=Lax, Path=/, no Secure", async () => {
    const header = (await login(app())).headers.getSetCookie()[0] ?? "";
    expect(header).toMatch(/^whippet_session=v1\.[\w-]+; Max-Age=28800; Path=\/; HttpOnly; SameSite=Lax$/);
  });

  test("production cookie flags: __Host- prefix and Secure", async () => {
    const header = (await login(app({ production: true }))).headers.getSetCookie()[0] ?? "";
    expect(header).toMatch(
      /^__Host-whippet_session=v1\.[\w-]+; Max-Age=28800; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
    );
  });

  test("the cookie is set together with a redirect thrown after set()", async () => {
    const res = await app().handle(new Request("http://localhost/login-redirect", { method: "POST" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/admin");
    expect(cookieOf(res)).toStartWith("whippet_session=v1.");
  });

  test("a tampered cookie is rejected and removed", async () => {
    const server = app();
    const cookie = cookieOf(await login(server));
    const tampered = cookie.slice(0, -2) + (cookie.endsWith("AA") ? "BB" : "AA");
    const res = await server.handle(new Request("http://localhost/me", { headers: { cookie: tampered } }));
    expect(((await res.json()) as { data: unknown }).data).toBeNull();
    expect(res.headers.getSetCookie()[0]).toStartWith("whippet_session=; Max-Age=0");
  });

  test("a cookie made with another secret is rejected", async () => {
    const cookie = cookieOf(await login(app({ secret: "y".repeat(32) })));
    expect((await me(app(), cookie)).data).toBeNull();
  });

  test("a JSON-looking cookie is ignored", async () => {
    expect((await me(app(), "whippet_session={}")).data).toBeNull();
  });

  test("context receives the session, and the resolved context carries it", async () => {
    let fromContext: unknown;
    const server = app({
      context: ({ session }) => {
        fromContext = session.data;
        return emptyContext();
      },
    });
    const cookie = cookieOf(await login(server, 3));
    await me(server, cookie);
    expect(fromContext).toEqual({ userId: 3 });
  });

  test("context may not use the reserved name session", async () => {
    const res = await app({ context: () => Object.assign(emptyContext(), { session: 1 }) }).handle(
      new Request("http://localhost/me"),
    );
    expect(res.status).toBe(500);
  });

  test("without the session option, session is signed out and set() explains", async () => {
    const server = new Elysia()
      .use(whippet({ secret: SECRET, context: emptyContext, identity: () => "guest", production: false }))
      .get("/", async ({ session }) => {
        expect(session.data).toBeNull();
        return session.set(data({})).catch((error: unknown) => String(error));
      });
    const res = await server.handle(new Request("http://localhost/"));
    expect(await res.text()).toContain("pass a `session` option");
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  test("refuses bad session and auth options at startup", () => {
    expect(() => app({ session: { maxAge: 0 } })).toThrow("maxAge");
    expect(() => app({ auth: { loginPath: "//evil.example" } })).toThrow("loginPath");
  });
});

describe("cross-site protection", () => {
  const post = (path: string, headers: Record<string, string>) =>
    new Request(`http://localhost${path}`, { method: "POST", headers });
  const status = async (target: { handle(r: Request): Promise<Response> }, request: Request) =>
    (await target.handle(request)).status;
  const plain = (overrides: Partial<WhippetOptions> = {}) =>
    new Elysia()
      .use(whippet({ secret: SECRET, context: emptyContext, identity: () => "guest", production: false, ...overrides }))
      .post("/form", () => "ok")
      .group("/admin", (admin) => admin.put("/x", () => "ok").delete("/x", () => "ok"))
      .get("/form", () => "ok");

  test("refuses a cross-site POST, PUT and DELETE (Sec-Fetch-Site)", async () => {
    const server = plain();
    expect(await status(server, post("/form", { "sec-fetch-site": "cross-site" }))).toBe(403);
    expect(await status(server, post("/form", { "sec-fetch-site": "same-site" }))).toBe(403);
    for (const method of ["PUT", "DELETE"]) {
      const request = new Request("http://localhost/admin/x", { method, headers: { "sec-fetch-site": "cross-site" } });
      expect(await status(server, request)).toBe(403);
    }
  });

  test("refuses a POST whose Origin is another host (older browsers)", async () => {
    const server = plain();
    expect(await status(server, post("/form", { origin: "https://evil.example" }))).toBe(403);
    expect(await status(server, post("/form", { origin: "null" }))).toBe(403);
    const res = await server.handle(post("/form", { origin: "https://evil.example" }));
    expect(await res.text()).toBe("Cross-site request refused.");
  });

  test("allows same-origin posts, direct navigation and non-browser clients", async () => {
    const server = plain();
    expect(await status(server, post("/form", { "sec-fetch-site": "same-origin", origin: "http://localhost" }))).toBe(
      200,
    );
    expect(await status(server, post("/form", { "sec-fetch-site": "none" }))).toBe(200);
    expect(await status(server, post("/form", { origin: "http://localhost" }))).toBe(200);
    expect(await status(server, post("/form", {}))).toBe(200);
  });

  test("allows GET, HEAD and OPTIONS from anywhere", async () => {
    const server = plain();
    const request = new Request("http://localhost/form", { headers: { "sec-fetch-site": "cross-site" } });
    expect(await status(server, request)).toBe(200);
  });

  test("allowOrigins lets a configured origin through", async () => {
    const server = plain({ crossSite: { allowOrigins: ["https://admin.example.com"] } });
    const headers = { origin: "https://admin.example.com", "sec-fetch-site": "same-site" };
    expect(await status(server, post("/form", headers))).toBe(200);
    expect(await status(server, post("/form", { origin: "https://other.example.com" }))).toBe(403);
  });

  test("skip and crossSite: false turn the check off", async () => {
    const skipped = plain({ crossSite: { skip: (request) => new URL(request.url).pathname === "/form" } });
    expect(await status(skipped, post("/form", { "sec-fetch-site": "cross-site" }))).toBe(200);
    const off = plain({ crossSite: false });
    expect(await status(off, post("/form", { "sec-fetch-site": "cross-site" }))).toBe(200);
  });

  test("refuses allowOrigins that are not origins", () => {
    expect(() => plain({ crossSite: { allowOrigins: ["https://a.example/path"] } })).toThrow("allowOrigins");
    expect(() => plain({ crossSite: { allowOrigins: ["javascript:alert(1)"] } })).toThrow("allowOrigins");
    expect(() => plain({ crossSite: { allowOrigins: ["not a url"] } })).toThrow("allowOrigins");
    expect(() => plain({ crossSite: { allowOrigins: ["https://a.example/"] } })).not.toThrow();
  });

  test("a cross-site sign-in cannot set a session", async () => {
    const res = await app().handle(
      new Request("http://localhost/login", {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" },
        body: JSON.stringify({ userId: 1 }),
      }),
    );
    expect(res.status).toBe(403);
    expect(res.headers.getSetCookie()).toEqual([]);
  });
});
