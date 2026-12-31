/**
 * Server routes, middleware, error pages, head tags and the sitemap through the Elysia plugin (decisions 0210 to
 * 0215), on the fixture project in `test/router/fixtures-api`.
 */
import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../src/app";
import { whippet, type WhippetOptions } from "../../src/elysia";
import type { Context } from "../../src/index";

const SECRET = "x".repeat(32);
const ROOT = join(import.meta.dir, "../router/fixtures-api");
// These tests read no Context field. The assertion keeps them type-checking whatever fields an application adds.
const emptyContext = (): Context => Object.create(null) as Context;

const logged: { error: unknown; id: string }[] = [];

function app(overrides: Partial<WhippetOptions> = {}) {
  return new Elysia().use(
    whippet({
      secret: SECRET,
      context: emptyContext,
      identity: () => "guest",
      production: false,
      root: ROOT,
      pages: "app/pages",
      api: "app/api",
      middleware: "app/middleware",
      onError: (error, id) => logged.push({ error, id }),
      ...overrides,
    }),
  );
}

const dev = app();
const prod = app({ production: true, site: { url: "https://example.com/", sitemap: { exclude: ["/admin*"] } } });

interface Target {
  handle(request: Request): Promise<Response>;
}

async function call(path: string, init: RequestInit = {}, target: Target = dev) {
  const response = await target.handle(new Request(`http://localhost${path}`, init));
  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, headers: response.headers, text, json };
}

const postJson = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

describe("server routes", () => {
  test("a returned value is JSON", async () => {
    const answer = await call("/api/health");
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toStartWith("application/json");
    expect(answer.json).toEqual({ ok: true });
  });

  test("plain handlers get the query and the parsed body", async () => {
    expect((await call("/api/echo?a=1&b=2")).json).toEqual({ query: { a: "1", b: "2" } });
    const posted = await call("/api/echo", postJson({ x: [1, 2] }));
    expect(posted.json).toEqual({ body: { x: [1, 2] } });
    expect(posted.headers.get("x-echo")).toBe("1");
  });

  test("a string is JSON too, and nothing is 204", async () => {
    expect((await call("/api/echo", { method: "PUT" })).text).toBe('"text"');
    const deleted = await call("/api/echo", { method: "DELETE" });
    expect(deleted.status).toBe(204);
    expect(deleted.text).toBe("");
  });

  test("HEAD uses GET", async () => {
    const answer = await call("/api/health", { method: "HEAD" });
    expect(answer.status).toBe(200);
  });

  test("a method the module does not export is 405 with Allow; OPTIONS lists them", async () => {
    const answer = await call("/api/health", { method: "POST" });
    expect(answer.status).toBe(405);
    expect(answer.headers.get("allow")).toBe("GET");
    expect(answer.json).toEqual({ status: 405, error: "Method not allowed" });
    const options = await call("/api/users", { method: "OPTIONS" });
    expect(options.status).toBe(204);
    expect(options.headers.get("allow")).toBe("GET, POST");
  });

  test("params are coerced by their schema; invalid params are 404", async () => {
    expect((await call("/api/users/1")).json).toEqual({ id: 1, signedIn: false });
    expect((await call("/api/users/abc")).status).toBe(404);
    const missing = await call("/api/users/2");
    expect(missing.status).toBe(404);
    expect(missing.json).toEqual({ status: 404, error: "Not found" });
  });

  test("query defaults apply; an invalid query is 400 with issues", async () => {
    expect((await call("/api/users")).json).toEqual({ limit: 2 });
    expect((await call("/api/users?limit=5")).json).toEqual({ limit: 5 });
    const bad = await call("/api/users?limit=50");
    expect(bad.status).toBe(400);
    expect(bad.json).toEqual({ status: 400, error: "The query string does not match the route's schema." });
  });

  test("the body is validated, unknown properties are dropped, and an invalid body is 422", async () => {
    const created = await call("/api/users", postJson({ name: "Ada", admin: true }));
    expect(created.status).toBe(201);
    expect(created.json).toEqual({ created: { name: "Ada" } });
    const bad = await call("/api/users", postJson({ name: "", password: "hunter2" }));
    expect(bad.status).toBe(422);
    expect(bad.text).not.toContain("hunter2");
    expect(bad.json).toMatchObject({ status: 422 });
    expect((bad.json as { issues: { path: string }[] }).issues.map((issue) => issue.path)).toContain("/name");
  });

  test("a body that is not valid JSON is 400 in JSON", async () => {
    const answer = await call("/api/echo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    expect(answer.status).toBe(400);
    expect(answer.json).toEqual({ status: 400, error: "The body could not be parsed." });
  });

  test("a thrown redirect is a 303", async () => {
    const answer = await call("/api/users/1", { method: "PATCH" });
    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe("/api/users/1");
  });

  test("a catch-all gets the rest of the path, decoded", async () => {
    expect((await call("/api/files/a/b%20c.txt")).json).toEqual({ path: "a/b c.txt" });
    expect((await call("/api/files/%E0%A4%A")).status).toBe(404);
  });

  test("unknown paths under /api are JSON 404s, not the HTML 404 page", async () => {
    for (const path of ["/api", "/api/nothing", "/api/users/1/more"]) {
      const answer = await call(path);
      expect(answer.status).toBe(404);
      expect(answer.json).toEqual({ status: 404, error: "Not found" });
    }
    expect((await call("/api/nothing", { method: "DELETE" })).status).toBe(404);
  });

  test("files starting with _ are not routes", async () => {
    expect((await call("/api/_helper")).status).toBe(404);
  });

  test("a module whose export is not a handler, or that exports none, fails in JSON", async () => {
    const broken = await call("/api/broken");
    expect(broken.status).toBe(500);
    expect(broken.json).toMatchObject({ status: 500 });
    expect((broken.json as { error: string }).error).toContain("export GET must be a function");
    expect(((await call("/api/empty")).json as { error: string }).error).toContain("exports no handler");
  });

  test("a server error is JSON with an id: details in development, a generic message in production", async () => {
    const devAnswer = await call("/api/boom");
    expect(devAnswer.status).toBe(500);
    expect(devAnswer.json).toMatchObject({ status: 500, error: "Error: secret detail" });
    const prodAnswer = await call("/api/boom", {}, prod);
    expect(prodAnswer.status).toBe(500);
    expect(prodAnswer.text).not.toContain("secret detail");
    const { id } = prodAnswer.json as { id: string };
    expect(logged.some((entry) => entry.id === id)).toBe(true);
  });

  test("cross-site posts are refused like any other route", async () => {
    const answer = await call(
      "/api/echo",
      postJson({}, { origin: "https://evil.example", "sec-fetch-site": "cross-site" }),
    );
    expect(answer.status).toBe(403);
  });
});

describe("middleware", () => {
  test("global middleware runs before every page and server route, in file name order, and adds headers", async () => {
    const page = await call("/plain");
    expect(page.headers.get("x-order")).toBe("global");
    expect(page.headers.get("x-route")).toBe("page /plain");
    expect(page.headers.getSetCookie()).toContain("seen=1; Path=/");
    const api = await call("/api/health");
    expect(api.headers.get("x-route")).toBe("api /api/health");
  });

  test("a returned Response answers the request", async () => {
    const answer = await call("/plain?stop");
    expect(answer.status).toBe(418);
    expect(answer.text).toBe("stopped");
    expect((await call("/api/health?stop")).status).toBe(418);
  });

  test("_middleware.ts guards its directory, after the global middleware", async () => {
    const refused = await call("/api/secure/data");
    expect(refused.status).toBe(401);
    expect(refused.headers.get("x-order")).toBe("global");
    const allowed = await call("/api/secure/data", { headers: { authorization: "Bearer ok" } });
    expect(allowed.json).toEqual({ secret: 1 });
    expect(allowed.headers.get("x-order")).toBe("global, secure");
  });

  test("page middleware may redirect before any @route runs", async () => {
    const redirected = await call("/admin");
    expect(redirected.status).toBe(303);
    expect(redirected.headers.get("location")).toBe("/login");
    const allowed = await call("/admin", { headers: { "x-admin": "yes" } });
    expect(allowed.text).toContain("<p>admin home</p>");
    expect(allowed.headers.get("x-order")).toBe("global, admin");
    expect((await call("/plain")).headers.get("x-order")).toBe("global");
  });

  test("a middleware may throw notFound(), and one that exports no function fails every route below it", async () => {
    expect((await call("/api/hidden/x")).json).toEqual({ status: 404, error: "Not found" });
    const broken = await call("/api/badguard/x");
    expect(broken.status).toBe(500);
    expect((broken.json as { error: string }).error).toContain("must default-export a function");
  });

  test("404 pages do not run middleware", async () => {
    const answer = await call("/nowhere");
    expect(answer.status).toBe(404);
    expect(answer.headers.get("x-route")).toBeNull();
  });
});

describe("error pages", () => {
  test("error.whip renders with its layouts and the error's message in development", async () => {
    const answer = await call("/boom");
    expect(answer.status).toBe(500);
    expect(answer.text).toContain("<title>Fixture</title>");
    expect(answer.text).toContain("<h1>Error 500</h1>");
    expect(answer.text).toContain("SyntaxError");
  });

  test("in production the message is generic and the id matches the log", async () => {
    const answer = await call("/boom", {}, prod);
    expect(answer.status).toBe(500);
    expect(answer.text).not.toContain("SyntaxError");
    expect(answer.text).toContain("Something went wrong on our side.");
    const id = /<p class="id">([\w-]+)<\/p>/.exec(answer.text)?.[1];
    expect(logged.some((entry) => entry.id === id)).toBe(true);
  });

  test("the nearest error.whip by path answers, also below a guarded directory", async () => {
    const answer = await call("/admin/boom", { headers: { "x-admin": "yes" } });
    expect(answer.status).toBe(500);
    expect(answer.text).toContain("<h1>Error 500</h1>");
  });

  test("without error.whip, development keeps Elysia's answer and production the built-in page", async () => {
    const plain = new Elysia()
      .use(whippet({ secret: SECRET, production: true, root: ROOT, onError: () => undefined }))
      .get("/x", () => {
        throw new Error("nope");
      });
    const answer = await plain.handle(new Request("http://localhost/x"));
    expect(answer.status).toBe(500);
    expect(await answer.text()).toContain("Error id:");
  });

  test("an error.whip that fails itself falls back to the built-in page", async () => {
    const dir = mkdtempSync(join(tmpdir(), "whippet-error-"));
    try {
      mkdirSync(join(dir, "pages"));
      writeFileSync(
        join(dir, "pages", "boom.whip"),
        '@route\n  load value = JSON.parse("{") as unknown\n\np {String(value)}\n',
      );
      writeFileSync(
        join(dir, "pages", "error.whip"),
        '@route\n  load value = JSON.parse("[") as unknown\n\np {String(value)}\n',
      );
      const broken = new Elysia().use(
        whippet({ secret: SECRET, production: true, root: dir, pages: "pages", onError: () => undefined }),
      );
      const answer = await broken.handle(new Request("http://localhost/boom"));
      expect(answer.status).toBe(500);
      expect(await answer.text()).toContain("Error id:");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("head tags and the sitemap", () => {
  test("@whippetHead writes the description, canonical link and Open Graph tags", async () => {
    const answer = await call("/", {}, prod);
    expect(answer.text).toContain("<title>Home</title>");
    expect(answer.text).toContain('<meta name="description" content="The &quot;home&quot; page &amp; more">');
    expect(answer.text).toContain('<link rel="canonical" href="https://example.com/">');
    expect(answer.text).toContain('<meta property="og:image" content="https://example.com/og/home.png">');
    expect(answer.text).toContain('<meta name="twitter:card" content="summary_large_image">');
  });

  test("Markdown pages use their frontmatter", async () => {
    const answer = await call("/about", {}, prod);
    expect(answer.text).toContain('<meta property="og:title" content="About">');
    expect(answer.text).toContain('<meta property="og:image" content="https://cdn.example.com/about.png">');
  });

  test("a page with nothing to say writes no tags", async () => {
    expect((await call("/plain")).text).toBe(
      "<html><head><title>Fixture</title></head><body><p>plain</p></body></html>",
    );
  });

  test("/sitemap.xml lists the static pages under site.url", async () => {
    const answer = await call("/sitemap.xml", {}, prod);
    expect(answer.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    expect(answer.text).toContain("<loc>https://example.com/</loc>");
    expect(answer.text).toContain("<loc>https://example.com/about</loc>");
    expect(answer.text).not.toContain("/admin");
    expect(answer.text).not.toContain("/users");
    expect((await call("/sitemap.xml")).status).toBe(404);
  });

  test("site.url must be an http(s) address", () => {
    expect(() => app({ site: { url: "ftp://example.com" } })).toThrow("must be an http(s) URL");
  });
});

describe("startup checks and createApp", () => {
  test("a page under /api stops startup", () => {
    const dir = mkdtempSync(join(tmpdir(), "whippet-api-"));
    try {
      mkdirSync(join(dir, "pages", "api"), { recursive: true });
      mkdirSync(join(dir, "api"));
      writeFileSync(join(dir, "pages", "api", "x.whip"), "p x\n");
      expect(() => whippet({ secret: SECRET, production: false, root: dir, pages: "pages", api: "api" })).toThrow(
        "is under /api",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("createApp mounts app/api and app/middleware when they exist", async () => {
    const created = await createApp({ secret: SECRET }, { root: ROOT, dev: true });
    expect((await created.handle(new Request("http://localhost/api/health"))).headers.get("x-order")).toBe("global");
  });
});
