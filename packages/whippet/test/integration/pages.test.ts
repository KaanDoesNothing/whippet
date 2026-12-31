/**
 * File routes through the Elysia plugin (decisions 0110 to 0113): pages, layouts, `@route` validation and loads,
 * `notFound()`, `404.whip`, redirects, static files, and `createApp` / `loadConfig`.
 */
import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, defineServer } from "../../src/app";
import { defineConfig, loadConfig } from "../../src/config";
import { whippet, type WhippetOptions } from "../../src/elysia";
import { notFound, type Context } from "../../src/index";

const SECRET = "x".repeat(32);
const FIXTURES = join(import.meta.dir, "../router/fixtures");
// These tests read no Context field. The assertion keeps them type-checking whatever fields an application adds.
const emptyContext = (): Context => Object.create(null) as Context;

function app(overrides: Partial<WhippetOptions> = {}) {
  return new Elysia().use(
    whippet({
      secret: SECRET,
      context: emptyContext,
      identity: () => "guest",
      production: false,
      root: FIXTURES,
      pages: "app/pages",
      public: "public",
      ...overrides,
    }),
  );
}

const pagesApp = app();

async function get(path: string, method = "GET", target: { handle(request: Request): Promise<Response> } = pagesApp) {
  const response = await target.handle(new Request(`http://localhost${path}`, { method }));
  return { status: response.status, location: response.headers.get("location"), body: await response.text() };
}

describe("pages", () => {
  test("a page renders inside its layouts with their @route data", async () => {
    expect(await get("/")).toEqual({
      status: 200,
      location: null,
      body: '<div class="root" data-signed-in="false"><p>home</p></div>',
    });
    expect((await get("/users/3?page=2")).body).toBe(
      '<div class="root" data-signed-in="false"><section class="users" data-seen="3"><p>user 3 page 2</p></section></div>',
    );
  });

  test("responses are HTML", async () => {
    const response = await pagesApp.handle(new Request("http://localhost/about"));
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
  });

  test("query defaults apply, and a static segment wins over a parameter", async () => {
    expect((await get("/users/3")).body).toContain("<p>user 3 page 1</p>");
    expect((await get("/users/new")).body).toContain("<p>new user form</p>");
    expect((await get("/users")).body).toContain('data-seen="all"><p>all users</p>');
  });

  test("a catch-all receives the rest of the path under its own name", async () => {
    expect((await get("/files/a/b%20c.txt")).body).toContain("<p>file a/b c.txt</p>");
    expect((await get("/files/%E0%A4%A")).body).toContain("<p>missing from nowhere</p>");
    expect((await get("/users/%33")).body).toContain("<p>user 3 page 1</p>");
  });

  test("pages are rendered without props, so their defaults apply", async () => {
    expect((await get("/props")).body).toContain("<p>default title</p>");
  });

  test("files starting with _ and non-.whip files are not routes", async () => {
    expect((await get("/_partial")).status).toBe(404);
    expect((await get("/notes.txt")).status).toBe(404);
  });
});

describe("validation", () => {
  test("invalid params are a 404 with the nearest 404.whip", async () => {
    expect(await get("/users/abc")).toEqual({
      status: 404,
      location: null,
      body: '<div class="root" data-signed-in="false"><section class="users" data-seen="all"><p>no such user</p></section></div>',
    });
    expect((await get("/users/0")).status).toBe(404);
  });

  test("an invalid query is a 400", async () => {
    const response = await get("/users/3?page=zero");
    expect(response.status).toBe(400);
    expect(response.body).toContain("<h1>Bad request</h1>");
    expect((await get("/users/3?page=0")).status).toBe(400);
  });
});

describe("not found", () => {
  test("notFound() in a load renders the nearest 404.whip", async () => {
    const missing = await get("/users/7");
    expect(missing.status).toBe(404);
    expect(missing.body).toContain("<p>no such user</p>");
    expect((await get("/gone")).body).toBe(
      '<div class="root" data-signed-in="false"><p>missing from nowhere</p></div>',
    );
  });

  test("an unknown path renders the 404.whip of its directory, which sees the query", async () => {
    expect(await get("/nothing/here?from=test")).toEqual({
      status: 404,
      location: null,
      body: '<div class="root" data-signed-in="false"><p>missing from test</p></div>',
    });
    expect((await get("/users/1/edit")).body).toContain("<p>no such user</p>");
  });

  test("a 404.whip inside a signed-in area redirects signed-out visitors", async () => {
    expect(await get("/admin/nothing")).toEqual({ status: 303, location: "/login", body: "" });
    expect((await get("/admin")).location).toBe("/login");
  });

  test("only GET and HEAD get the 404 page; other methods keep Elysia's answer", async () => {
    const post = await get("/nothing", "POST");
    expect(post.status).toBe(404);
    expect(post.body).not.toContain("missing from");
    expect((await get("/nothing", "HEAD")).status).toBe(404);
  });

  test("notFound() from an app's own route uses the 404 page too", async () => {
    const withRoute = app().get("/api/thing", () => {
      throw notFound();
    });
    expect(await get("/api/thing", "GET", withRoute)).toEqual({
      status: 404,
      location: null,
      body: '<div class="root" data-signed-in="false"><p>missing from nowhere</p></div>',
    });
  });

  test("without pages, notFound() gives a plain 404 page and unknown paths keep Elysia's answer", async () => {
    const plain = new Elysia()
      .use(whippet({ secret: SECRET, context: emptyContext, identity: () => "guest", production: false }))
      .get("/thing", () => {
        throw notFound();
      });
    const thing = await get("/thing", "GET", plain);
    expect(thing.status).toBe(404);
    expect(thing.body).toContain("<h1>Not found</h1>");
    expect((await get("/other", "GET", plain)).body).toBe("NOT_FOUND");
  });

  test("a 404.whip that itself calls notFound() falls back to the plain page", async () => {
    const dir = mkdtempSync(join(FIXTURES, "../loop-"));
    const pages = join(dir, "pages");
    await Bun.write(join(pages, "404.whip"), "@route\n  load x = notFound()\n");
    try {
      const loop = new Elysia().use(
        whippet({ secret: SECRET, context: emptyContext, identity: () => "guest", root: dir, pages: "pages" }),
      );
      const response = await get("/x", "GET", loop);
      expect(response.status).toBe(404);
      expect(response.body).toContain("<h1>Not found</h1>");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("errors in pages", () => {
  test("a throwing load is a server error", async () => {
    expect((await get("/boom")).status).toBe(500);
    const production = app({ production: true, onError: () => undefined });
    const response = await get("/boom", "GET", production);
    expect(response.status).toBe(500);
    expect(response.body).toContain("Something went wrong");
  });

  test("a redirect from a load is a 303", async () => {
    expect((await get("/admin")).status).toBe(303);
  });
});

describe("public files", () => {
  test("are served before routes", async () => {
    const response = await get("/robots.txt");
    expect(response).toEqual({ status: 200, location: null, body: "User-agent: *\n" });
  });

  test("hidden files and traversal fall through to the 404 page", async () => {
    expect((await get("/.env")).status).toBe(404);
    expect((await get("/%2e%2e/secret.txt")).status).toBe(404);
    expect((await get("/..%2fsecret.txt")).status).toBe(404);
  });
});

describe("startup", () => {
  test("a pages directory with a bad file name stops the plugin", () => {
    const dir = mkdtempSync(join(tmpdir(), "whippet-bad-"));
    writeFileSync(join(dir, "x"), "");
    expect(() => app({ root: dir, pages: "x" })).toThrow();
  });
});

describe("config and createApp", () => {
  test("defineConfig returns the options unchanged", () => {
    const config = { secret: SECRET, pages: "./app/pages" };
    expect(defineConfig(config)).toBe(config);
  });

  test("loadConfig imports whippet.config.ts, or falls back to WHIPPET_SECRET", async () => {
    const dir = mkdtempSync(join(tmpdir(), "whippet-config-"));
    const saved = Bun.env.WHIPPET_SECRET;
    Bun.env.WHIPPET_SECRET = "from-the-environment";
    try {
      expect(await loadConfig(dir)).toEqual({ secret: "from-the-environment" });
      delete Bun.env.WHIPPET_SECRET;
      expect(await loadConfig(dir)).toEqual({ secret: "" });
    } finally {
      if (saved === undefined) delete Bun.env.WHIPPET_SECRET;
      else Bun.env.WHIPPET_SECRET = saved;
    }
    writeFileSync(join(dir, "whippet.config.ts"), `export default { secret: "${SECRET}", public: "static" };`);
    expect(await loadConfig(dir)).toEqual({ secret: SECRET, public: "static" });
  });

  test("loadConfig reads whippet.config.js and refuses a file without a config", async () => {
    const js = mkdtempSync(join(tmpdir(), "whippet-config-"));
    writeFileSync(join(js, "whippet.config.js"), `export default { secret: "${SECRET}" };`);
    expect(await loadConfig(js)).toEqual({ secret: SECRET });
    const bad = mkdtempSync(join(tmpdir(), "whippet-config-"));
    writeFileSync(join(bad, "whippet.config.ts"), "export const secret = 1;");
    await expect(loadConfig(bad)).rejects.toThrow("must export default defineConfig({ secret, ... })");
  });

  test("createApp mounts app/pages and public/ by convention", async () => {
    const site = await createApp(
      { secret: SECRET, context: emptyContext, identity: () => "guest", onError: () => undefined },
      { root: FIXTURES },
    );
    expect((await get("/", "GET", site)).body).toContain("<p>home</p>");
    expect((await get("/robots.txt", "GET", site)).status).toBe(200);
    // Production by default: error details stay hidden.
    expect((await get("/boom", "GET", site)).body).toContain("Something went wrong");
    const dev = await createApp(
      { secret: SECRET, context: emptyContext, identity: () => "guest" },
      {
        root: FIXTURES,
        dev: true,
      },
    );
    expect((await get("/boom", "GET", dev)).body).not.toContain("Something went wrong");
  });

  test("createApp without pages or public serves only the plugin", async () => {
    const empty = await createApp(
      { secret: SECRET, context: emptyContext, identity: () => "guest" },
      { root: mkdtempSync(join(tmpdir(), "whippet-empty-")) },
    );
    expect((await get("/", "GET", empty)).body).toBe("NOT_FOUND");
  });

  test("createApp resolves the config's root and directories against the project", async () => {
    const site = await createApp(
      {
        secret: SECRET,
        context: emptyContext,
        identity: () => "guest",
        root: "app",
        pages: "pages",
        public: "../public",
      },
      { root: FIXTURES },
    );
    expect((await get("/about", "GET", site)).body).toContain("<p>about</p>");
    expect((await get("/robots.txt", "GET", site)).status).toBe(200);
  });

  test("defineServer returns its function, whose routes get the typed session (decision 0130)", async () => {
    const extend = defineServer((site) =>
      site.get("/who", ({ session, whippet: ctx }) => String(session === ctx.session)),
    );
    const site = extend(app());
    expect((await get("/who", "GET", site)).body).toBe("true");
  });
});
