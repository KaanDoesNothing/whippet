/**
 * The server engine through the Elysia plugin (decisions 0400 to 0419): route rules, the page cache and its
 * security limits, runtime config in pages and responses, and tasks with the server's lifecycle.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { join } from "node:path";
import { whippet, type WhippetOptions } from "../../src/elysia";
import type { Context } from "../../src/index";
import { invalidate, storage } from "../../src/storage/index";
import { isTaskRunning, runTask } from "../../src/tasks/task";
import { stopGracefully } from "../../src/cli/shutdown";

const SECRET = "x".repeat(32);
const ROOT = join(import.meta.dir, "fixtures");
// These tests read no Context field; the assertion keeps them type-checking whatever fields an application adds.
const emptyContext = (): Context => Object.create(null) as Context;

function app(overrides: Partial<WhippetOptions> = {}) {
  return new Elysia().use(
    whippet({
      secret: SECRET,
      context: emptyContext,
      production: true,
      root: ROOT,
      pages: "app/pages",
      api: "app/api",
      tasks: "app/tasks",
      session: { store: "cookie" },
      live: { buildId: "test-build" },
      onError: () => undefined,
      ...overrides,
    }),
  );
}

async function get(target: { handle(request: Request): Promise<Response> }, path: string, init: RequestInit = {}) {
  const response = await target.handle(new Request(`http://localhost${path}`, init));
  return { status: response.status, headers: response.headers, text: await response.text() };
}

const renderOf = (text: string): number => Number(/render (\d+)/.exec(text)?.[1] ?? NaN);

describe("route rules", () => {
  const server = app({
    routeRules: {
      "/": { swr: 60 },
      "/blog/**": { cache: { maxAge: 60, swr: false }, headers: { "x-section": "blog" } },
      "/blog/fresh": { cache: false },
      "/live": { swr: 60 },
      "/config": { isr: true },
      "/old": { redirect: { to: "/new", status: 301 } },
      "/docs/**": { redirect: "/guide/**" },
      "/api/**": { cors: true, swr: 60 },
      "/private/**": { cors: { origin: ["https://a.example"], credentials: true, maxAge: "10m" } },
    },
    runtimeConfig: { apiSecret: "server-only-value", public: { apiBase: "/api/v1" } },
  });
  afterAll(async () => {
    await invalidate("pages");
  });

  test("a cached page renders once and is served from storage", async () => {
    const first = await get(server, "/");
    const second = await get(server, "/");
    expect(first.headers.get("x-whippet-cache")).toBe("MISS");
    expect(second.headers.get("x-whippet-cache")).toBe("HIT");
    expect(renderOf(second.text)).toBe(renderOf(first.text));
    expect(second.headers.get("vary")).toContain("Cookie");
  });

  test("query strings are cached apart, in any order", async () => {
    const a = await get(server, "/?a=1&b=2");
    const b = await get(server, "/?b=2&a=1");
    const c = await get(server, "/?a=2");
    expect(b.headers.get("x-whippet-cache")).toBe("HIT");
    expect(renderOf(a.text)).toBe(renderOf(b.text));
    expect(renderOf(c.text)).not.toBe(renderOf(a.text));
  });

  test("a request with a cookie or Authorization is never served from or stored in the cache", async () => {
    await get(server, "/");
    for (const headers of [{ cookie: "whippet_session=abc" }, { authorization: "Bearer t" }]) {
      const personal = await get(server, "/", { headers });
      expect(personal.headers.get("x-whippet-cache")).toBe("BYPASS");
      expect(personal.headers.get("cache-control")).toBe("private, no-store");
    }
    const after = await get(server, "/");
    expect(after.headers.get("x-whippet-cache")).toBe("HIT");
  });

  test("a signed-in visitor gets a fresh page, and the guest cache keeps the guest page", async () => {
    const login = await server.handle(new Request("http://localhost/api/login", { method: "POST" }));
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    expect(cookie).toContain("=");
    const guest = await get(server, "/blog/a");
    const signedIn = await get(server, "/blog/a", { headers: { cookie } });
    expect(signedIn.headers.get("x-whippet-cache")).toBe("BYPASS");
    expect(signedIn.text).not.toBe(guest.text);
    expect((await get(server, "/blog/a")).text).toBe(guest.text);
  });

  test("pages with a live component are never cached: their snapshot belongs to one identity", async () => {
    const first = await get(server, "/live");
    const second = await get(server, "/live");
    expect(first.text).toContain('data-whippet="');
    expect(first.headers.get("x-whippet-cache")).toBe("BYPASS");
    expect(second.headers.get("x-whippet-cache")).toBe("BYPASS");
    expect(second.headers.get("cache-control")).toBe("private, no-store");
    expect(first.text).not.toBe(second.text);
  });

  test("the most specific rule wins: cache: false under a cached pattern", async () => {
    const page = await get(server, "/blog/fresh");
    expect(page.headers.get("x-whippet-cache")).toBeNull();
    expect(page.headers.get("x-section")).toBe("blog");
  });

  test("invalidate drops a page with all its query strings", async () => {
    const before = await get(server, "/blog/b?x=1");
    await invalidate("pages", "/blog/b");
    const after = await get(server, "/blog/b?x=1");
    expect(after.headers.get("x-whippet-cache")).toBe("MISS");
    expect(after.text).not.toBe(before.text);
  });

  test("redirects, with the rest of the path and the query string", async () => {
    const old = await server.handle(new Request("http://localhost/old"));
    expect(old.status).toBe(301);
    expect(old.headers.get("location")).toBe("/new");
    const docs = await server.handle(new Request("http://localhost/docs/a/b?x=1"));
    expect(docs.status).toBe(307);
    expect(docs.headers.get("location")).toBe("/guide/a/b?x=1");
    // A doubled slash can never become a protocol-relative URL that leaves the site.
    const sneaky = await server.handle(new Request("http://localhost/docs//evil.example"));
    expect(sneaky.headers.get("location")).toBe("/guide/evil.example");
  });

  test("CORS: preflights, headers, and credentials only for listed origins", async () => {
    const preflight = await server.handle(
      new Request("http://localhost/api/stats", {
        method: "OPTIONS",
        headers: {
          origin: "https://x.example",
          "access-control-request-method": "GET",
          "access-control-request-headers": "x-a",
        },
      }),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
    expect(preflight.headers.get("access-control-allow-headers")).toBe("x-a");
    const api = await get(server, "/api/stats", { headers: { origin: "https://x.example" } });
    expect(api.headers.get("access-control-allow-origin")).toBe("*");
    const allowed = await server.handle(
      new Request("http://localhost/private/x", {
        method: "OPTIONS",
        headers: { origin: "https://a.example", "access-control-request-method": "POST" },
      }),
    );
    expect(allowed.headers.get("access-control-allow-origin")).toBe("https://a.example");
    expect(allowed.headers.get("access-control-allow-credentials")).toBe("true");
    expect(allowed.headers.get("access-control-max-age")).toBe("600");
    const refused = await server.handle(
      new Request("http://localhost/private/x", {
        method: "OPTIONS",
        headers: { origin: "https://evil.example", "access-control-request-method": "POST" },
      }),
    );
    expect(refused.headers.get("access-control-allow-origin")).toBeNull();
  });

  test("server routes are cached too", async () => {
    const first = await get(server, "/api/stats");
    const second = await get(server, "/api/stats");
    expect(second.headers.get("x-whippet-cache")).toBe("HIT");
    expect(second.text).toBe(first.text);
    expect(second.headers.get("content-type")).toContain("application/json");
  });

  test("runtime config: ctx.config in pages, public part in the head, private values never", async () => {
    const page = await get(server, "/config");
    expect(page.text).toContain("api /api/v1");
    expect(page.text).toContain('<script type="application/json" id="whippet-config">{"apiBase":"/api/v1"}</script>');
    expect(page.text).not.toContain("server-only-value");
    expect(page.text).not.toContain("apiSecret");
  });
});

describe("runtime config from the environment", () => {
  test("WHIPPET_PUBLIC_* overrides and the tag escapes markup", async () => {
    const before = Bun.env.WHIPPET_PUBLIC_API_BASE;
    Bun.env.WHIPPET_PUBLIC_API_BASE = "</script><script>alert(1)</script>";
    try {
      const server = app({ runtimeConfig: { public: { apiBase: "" } } });
      const page = await get(server, "/config");
      expect(page.text).not.toContain("</script><script>alert(1)");
      expect(page.text).toContain("\\u003c/script\\u003e");
    } finally {
      if (before === undefined) delete Bun.env.WHIPPET_PUBLIC_API_BASE;
      else Bun.env.WHIPPET_PUBLIC_API_BASE = before;
    }
  });

  test("a bad value stops startup with a clear error", () => {
    Bun.env.WHIPPET_RETRIES = "many";
    try {
      expect(() => app({ runtimeConfig: { retries: 3 } })).toThrow(
        'whippet: runtimeConfig.retries: WHIPPET_RETRIES="many" is not a number.',
      );
    } finally {
      delete Bun.env.WHIPPET_RETRIES;
    }
  });

  test("a context field named storage or config is refused, since ctx has its own", async () => {
    let logged: unknown = null;
    // The context function returns a field the plugin reserves; its type would refuse it, which is the point.
    const context = () => ({ storage: 1 }) as unknown as Context;
    const server = app({ context, onError: (error) => (logged = error) });
    expect((await get(server, "/config")).status).toBe(500);
    expect(String(logged)).toContain("`storage` is reserved");
  });
});

describe("startup checks", () => {
  test("bad rules, storage and schedules stop startup", () => {
    expect(() => app({ routeRules: { "/x": { ssr: "no" } as never } })).toThrow("`ssr` must be true or false");
    expect(() => app({ storage: { cache: { driver: "nope" } as never } })).toThrow('unknown driver "nope"');
    expect(() => app({ scheduledTasks: { "0 * * * *": ["missing"] } })).toThrow('"missing" is not a task');
    expect(() => app({ scheduledTasks: { "61 * * * *": ["cleanup"] } })).toThrow("minute 61 is out of range");
  });
});

describe("tasks", () => {
  test("runTask runs a task with storage and config, and ctx.storage is the same storage", async () => {
    const server = app({ runtimeConfig: { public: { site: "fixture" } } });
    const result = await runTask("cleanup", { payload: { days: 3 } });
    expect(result).toMatchObject({ name: "cleanup", days: 3, public: { site: "fixture" } });
    expect(await storage().get("tasks:last")).toBe("cleanup");
    expect(await runTask("db:migrate")).toBe("migrated");
    await expect(runTask("_helper")).rejects.toThrow("does not exist");
    await expect(runTask("broken")).rejects.toThrow("must export default defineTask");
    expect(server).toBeDefined();
  });

  test("one run at a time, and stopping the server waits for running tasks", async () => {
    const server = app({ scheduledTasks: { "@yearly": ["slow"] } });
    server.listen(0);
    const slow = runTask("slow");
    expect(isTaskRunning("slow")).toBe(true);
    await expect(runTask("slow")).rejects.toThrow("already running");
    const { releaseSlow } = await import("./fixtures/app/tasks/slow");
    let stopped = false;
    const stopping = stopGracefully(server, 5000).then(() => {
      stopped = true;
    });
    await Bun.sleep(20);
    expect(stopped).toBe(false);
    releaseSlow();
    expect(await slow).toBe("slow done");
    await stopping;
    expect(stopped).toBe(true);
  });
});
