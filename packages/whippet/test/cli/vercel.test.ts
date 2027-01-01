/**
 * `whippet build --preset vercel` (decision 0780): the cron translation, config.json and `.vc-config.json`, the
 * checks for what cannot run in a function, the request handler, and a full build of a temp project whose function
 * is then run the way Vercel's launcher runs it.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { compilePattern } from "../../src/rules/match";
import { cronField, vercelSchedule, vercelSchedules } from "../../src/cli/vercel/crons";
import {
  functionConfig,
  functionSettings,
  pageOverrides,
  patternSource,
  ruleHeaderRoutes,
  vercelConfig,
} from "../../src/cli/vercel/config";
import { projectFacts, vercelFindings, type ProjectFacts } from "../../src/cli/vercel/checks";
import { clientAddress, serveLocally, serveVercel, vercelFetch } from "../../src/cli/vercel/handler";
import { runVercelBuild } from "../../src/cli/vercel/output";
import { parseDeployArgs } from "../../src/cli/commands";
import { isServerless } from "../../src/serverless";
import { runScheduled } from "../../src/tasks/scheduler";
import { FAKE_FRAMEWORK, removeProject, tempProject, writeFiles } from "./helpers";

const roots: string[] = [];
const project = (files: Record<string, string>): string => {
  const root = tempProject(files);
  roots.push(root);
  return root;
};
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
});

describe("cron jobs", () => {
  test("fields are written as numbers and ranges", () => {
    expect(cronField(new Set([0, 1, 2, 3, 4, 5, 6]), 0, 6)).toBe("*");
    expect(cronField(new Set([1, 2, 3, 5, 9, 10]), 0, 59)).toBe("1-3,5,9-10");
    expect(cronField(new Set([7]), 0, 23)).toBe("7");
  });

  test("macros, names, steps and Sunday as 7 become plain numbers", () => {
    expect(vercelSchedules("@daily")).toEqual(["0 0 * * *"]);
    expect(vercelSchedules("@hourly")).toEqual(["0 * * * *"]);
    expect(vercelSchedules("*/15 9-17 * * mon-fri")).toEqual(["0,15,30,45 9-17 * * 1-5"]);
    expect(vercelSchedules("0 3 * jan,jul sun")).toEqual(["0 3 * 1,7 0"]);
    expect(vercelSchedules("0 3 * * 7")).toEqual(["0 3 * * 0"]);
    expect(vercelSchedules("30 22/1 * * *")).toEqual(["30 22-23 * * *"]);
  });

  test("an expression with both day fields becomes one job per field", () => {
    expect(vercelSchedules("0 9 1 * mon")).toEqual(["0 9 1 * *", "0 9 * * 1"]);
  });

  test("the option becomes jobs and the table of tasks per path", () => {
    expect(vercelSchedule(undefined)).toEqual({ crons: [], tasks: {} });
    expect(vercelSchedule({ "@daily": "report", "0 9 1 * mon": ["a", "b"] })).toEqual({
      crons: [
        { path: "/_whippet/cron/0", schedule: "0 0 * * *" },
        { path: "/_whippet/cron/1", schedule: "0 9 1 * *" },
        { path: "/_whippet/cron/1", schedule: "0 9 * * 1" },
      ],
      tasks: { 0: ["report"], 1: ["a", "b"] },
    });
  });

  test("a bad option fails with the scheduler's message", () => {
    expect(() => vercelSchedule("daily")).toThrow("whippet: scheduledTasks: must be an object");
    expect(() => vercelSchedule({ "0 0 30 2 *": "x" })).toThrow('whippet: scheduledTasks["0 0 30 2 *"]');
    expect(() => vercelSchedule({ "@daily": [1] })).toThrow("name tasks as strings");
  });
});

describe("config.json", () => {
  test("route rule patterns become regular expressions", () => {
    const source = patternSource(compilePattern("/blog/**"), []);
    expect(source).toBe("^/blog(?:/.*)?/?$");
    const blog = new RegExp(source);
    expect(["/blog", "/blog/", "/blog/a/b"].every((path) => blog.test(path))).toBe(true);
    expect(blog.test("/blogs")).toBe(false);
    const page = new RegExp(patternSource(compilePattern("/docs/:page"), ["de", "fr"]));
    expect(["/docs/a", "/de/docs/a", "/fr/docs/a/"].every((path) => page.test(path))).toBe(true);
    expect(page.test("/docs/a/b")).toBe(false);
    expect(new RegExp(patternSource(compilePattern("/"), [])).test("/")).toBe(true);
    expect(patternSource(compilePattern("/a.b/*"), [])).toBe("^/a\\.b/[^/]+/?$");
  });

  test("rule headers go from the least to the most specific pattern", () => {
    const routes = ruleHeaderRoutes(
      {
        "/docs/intro": { headers: { "X-Robots-Tag": "all" } },
        "/**": { headers: { "x-robots-tag": "noindex" } },
        "/docs/**": { swr: 60 },
      },
      [],
    );
    expect(routes).toEqual([
      { src: "^(?:/.*)?/?$", headers: { "x-robots-tag": "noindex" }, continue: true },
      { src: "^/docs/intro/?$", headers: { "x-robots-tag": "all" }, continue: true },
    ]);
    expect(ruleHeaderRoutes(undefined, [])).toEqual([]);
    expect(() => ruleHeaderRoutes({ docs: { headers: {} } }, [])).toThrow('must start with "/"');
  });

  test("prerendered pages are served without .html", () => {
    expect(pageOverrides(["index.html", "about/index.html", "robots.txt", "a/b/index.html"])).toEqual({
      "about/index.html": { path: "about", contentType: "text/html; charset=utf-8" },
      "a/b/index.html": { path: "a/b", contentType: "text/html; charset=utf-8" },
    });
  });

  test("static files first, then the function; headers only for static files", () => {
    const config = vercelConfig({
      routeRules: { "/docs/**": { headers: { "x-docs": "1" } } },
      locales: [],
      securityHeaders: { "x-content-type-options": "nosniff" },
      pages: ["index.html", "docs/index.html"],
      crons: [{ path: "/_whippet/cron/0", schedule: "0 0 * * *" }],
      version: "1.2.3",
    });
    expect(config).toEqual({
      version: 3,
      routes: [
        // A refused form post's page renders in the function, not from its prerendered file (decision 0913).
        { src: "^/(.*)$", has: [{ type: "cookie", key: "__Secure-whippet-form" }], dest: "/__whippet" },
        { handle: "filesystem" },
        { src: "^/(.*)$", dest: "/__whippet" },
        { handle: "hit" },
        { src: "^/(.*)$", headers: { "x-content-type-options": "nosniff" }, continue: true },
        {
          src: "^/(?:_whippet/styles|_whippet/assets|_whippet/client)/(.*)$",
          headers: { "cache-control": "public, max-age=31536000, immutable" },
          continue: true,
        },
        { src: "^/docs(?:/.*)?/?$", headers: { "x-docs": "1" }, continue: true },
      ],
      overrides: { "docs/index.html": { path: "docs", contentType: "text/html; charset=utf-8" } },
      crons: [{ path: "/_whippet/cron/0", schedule: "0 0 * * *" }],
      framework: { slug: "whippet", version: "1.2.3" },
    });
    const bare = vercelConfig({ routeRules: undefined, locales: [], securityHeaders: {}, pages: [], crons: [] });
    expect(bare.routes).toHaveLength(5);
    expect(bare.framework).toEqual({ slug: "whippet" });
  });

  test(".vc-config.json runs index.mjs on Bun with streaming", () => {
    expect(functionConfig({ bunVersion: "1.4.x" })).toEqual({
      runtime: "bun1.4.x",
      handler: "index.mjs",
      launcherType: "Nodejs",
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
    });
    expect(functionConfig({ bunVersion: "1.x", regions: ["fra1"] })).toMatchObject({
      runtime: "bun1.x",
      regions: ["fra1"],
    });
  });

  test("bunVersion and regions come from vercel.json", () => {
    expect(functionSettings(null)).toEqual({ bunVersion: "1.4.x" });
    expect(functionSettings('{ "buildCommand": "x" }')).toEqual({ bunVersion: "1.4.x" });
    expect(functionSettings('{ "bunVersion": "1.x", "regions": ["fra1"] }')).toEqual({
      bunVersion: "1.x",
      regions: ["fra1"],
    });
    expect(functionSettings("{")).toBe("vercel.json is not valid JSON.");
    expect(functionSettings("3")).toBe("vercel.json must hold an object.");
    expect(functionSettings('{ "bunVersion": "1.5.x" }')).toContain('bunVersion must be "1.x" or "1.4.x"');
    expect(functionSettings('{ "regions": "fra1" }')).toContain("regions must be a list");
  });
});

describe("checks", () => {
  const facts = (over: Partial<ProjectFacts>): ProjectFacts => ({
    config: {},
    files: [],
    sources: new Map(),
    ...over,
  });
  const texts = (over: Partial<ProjectFacts>): string[] =>
    vercelFindings(facts(over)).map((finding) => `${finding.level}: ${finding.text}`);

  test("a plain project only hears about memory storage", () => {
    expect(texts({})).toHaveLength(1);
    expect(texts({})[0]).toMatch(/^note: ctx\.storage is kept in memory/);
    expect(texts({ config: { storage: { cache: { driver: "redis" } } } })).toEqual([]);
    expect(texts({ config: { storage: { cache: { get: () => null } } } })).toEqual([]);
  });

  test("storage on disk", () => {
    const found = texts({
      config: {
        storage: {
          "": { driver: "fs", base: "x" },
          db: { driver: "sqlite", path: "a.db" },
          m: { driver: "sqlite", path: ":memory:" },
        },
      },
    });
    const warnings = found.filter((text) => text.startsWith("warn"));
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('storage."" uses the fs driver');
    expect(warnings[1]).toContain("storage.db uses the sqlite driver");
  });

  test("scheduled tasks become cron jobs", () => {
    expect(texts({ config: { scheduledTasks: { "@daily": "x" } } })[0]).toContain("Vercel Cron Jobs");
  });

  test("jobs, email and their queue", () => {
    expect(texts({ files: ["app/jobs/send.ts"] }).filter((text) => text.startsWith("warn"))).toHaveLength(2);
    expect(texts({ config: { email: {} } }).some((text) => text.includes("Job workers"))).toBe(true);
    const redis = texts({ config: { jobs: { backend: "redis" } } });
    expect(redis.some((text) => text.includes("Job workers"))).toBe(true);
    expect(redis.some((text) => text.includes("job queue is SQLite"))).toBe(false);
    expect(texts({ config: { jobs: false } }).some((text) => text.includes("Job workers"))).toBe(false);
  });

  test("sockets and realtime", () => {
    const found = texts({ files: ["app/api/chat/socket.ts"], config: { realtime: {} } });
    expect(found.join("\n")).toContain("app/api/chat/socket.ts cannot run there");
    expect(found.join("\n")).toMatch(/^warn: Live updates.*memory broker/m);
    const shared = texts({ config: { realtime: { broker: "redis" } } });
    expect(shared.join("\n")).toMatch(/^note: Live updates stream/m);
    expect(texts({ config: { realtime: false } }).some((text) => text.includes("Live updates"))).toBe(false);
  });

  test("factories that keep data on disk, except in-memory databases", () => {
    const sources = new Map([
      ["app/uploads.ts", "export const u = diskUploads(dir);"],
      ["app/db.ts", 'export default defineDatabase({ path: "data/app.sqlite" });'],
      ["app/test-db.ts", 'const d = defineDatabase({ path: ":memory:" });'],
      ["app/sessions.ts", "sqliteSessionStore(db); sqliteBackend({ path: 'q' }); fsDriver({ base: 'x' })"],
    ]);
    const found = texts({ sources }).filter((text) => text.startsWith("warn"));
    expect(found.map((text) => text.split(")")[0])).toEqual([
      "warn: app/uploads.ts: diskUploads(",
      "warn: app/db.ts: defineDatabase(",
      "warn: app/sessions.ts: sqliteSessionStore(",
      "warn: app/sessions.ts: sqliteBackend(",
      "warn: app/sessions.ts: fsDriver(",
    ]);
  });

  test("uploads without storage", () => {
    expect(texts({ config: { uploads: {} } }).join("\n")).toContain("data/uploads");
    expect(texts({ config: { uploads: { storage: {} } } }).join("\n")).not.toContain("data/uploads");
  });

  test("facts are read from the project", () => {
    const root = project({
      "whippet.config.ts": "export default { jobs: true };\n",
      "app/api/socket.ts": "export default {};\n",
      "app/pages/index.whip": "p Hi",
      "app/node_modules/x/index.js": "ignored",
    });
    const read = projectFacts(root, { jobs: true });
    expect(read.files.toSorted()).toEqual(["app/api/socket.ts", "app/pages/index.whip"]);
    expect([...read.sources.keys()].toSorted()).toEqual(["app/api/socket.ts", "whippet.config.ts"]);
    expect(projectFacts(root, null).config).toEqual({});
  });
});

describe("the handler", () => {
  const app = () =>
    new Elysia()
      .get("/ip", ({ server, request }) => server?.requestIP(request)?.address ?? "none")
      .post(
        "/echo",
        async ({ request }) =>
          new Response(await request.text(), {
            status: 201,
            headers: { "x-method": request.method, "x-test": request.headers.get("x-test") ?? "" },
          }),
      )
      .get(
        "/stream",
        () =>
          new Response(
            new ReadableStream({
              async start(controller) {
                controller.enqueue(new TextEncoder().encode("first "));
                await Bun.sleep(50);
                controller.enqueue(new TextEncoder().encode("second"));
                controller.close();
              },
            }),
          ),
      )
      .get(
        "/hashed.js",
        () => new Response("x", { headers: { "cache-control": "public, max-age=31536000, immutable" } }),
      )
      .get("/private", () => new Response("x", { headers: { "cache-control": "private, immutable" } }));
  const base = "https://site.vercel.app";

  test("method, headers and body reach the app; the response is returned as made", async () => {
    const fetch = vercelFetch(app(), { tasks: {} });
    const response = await fetch(
      new Request(`${base}/echo`, { method: "POST", headers: { "x-test": "yes" }, body: "hello" }),
    );
    expect(response.status).toBe(201);
    expect(response.headers.get("x-method")).toBe("POST");
    expect(response.headers.get("x-test")).toBe("yes");
    expect(await response.text()).toBe("hello");
  });

  test("streamed responses stay streamed", async () => {
    const response = await vercelFetch(app(), { tasks: {} })(new Request(`${base}/stream`));
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    const first = await reader.read();
    expect(first.value).toBe("first ");
    const second = await reader.read();
    expect(second.value).toBe("second");
  });

  test("the client's address comes from Vercel's headers", async () => {
    const fetch = vercelFetch(app(), { tasks: {} });
    const ip = async (headers: Record<string, string>) => (await fetch(new Request(`${base}/ip`, { headers }))).text();
    expect(await ip({ "x-real-ip": "203.0.113.7" })).toBe("203.0.113.7");
    expect(await ip({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" })).toBe("198.51.100.1");
    expect(await ip({})).toBe("none");
    expect(clientAddress(new Request(base, { headers: { "x-real-ip": "2001:db8::1" } }))).toBe("2001:db8::1");
  });

  test("immutable responses are kept by the CDN; private ones are not", async () => {
    const fetch = vercelFetch(app(), { tasks: {} });
    const hashed = await fetch(new Request(`${base}/hashed.js`));
    expect(hashed.headers.get("vercel-cdn-cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await hashed.text()).toBe("x");
    expect((await fetch(new Request(`${base}/private`))).headers.get("vercel-cdn-cache-control")).toBeNull();
  });

  test("cron requests need the secret and run the tasks of their expression", async () => {
    const ran: string[] = [];
    const fetch = vercelFetch(app(), {
      tasks: { 0: ["cleanup", "report"], 1: ["broken"] },
      env: { CRON_SECRET: "s3cret" },
      now: () => new Date("2026-12-31T03:00:42.123Z"),
      run: (name, at) => {
        if (name === "broken") return Promise.reject(new Error("boom"));
        ran.push(`${name} ${at.toISOString()}`);
        return Promise.resolve(name === "report" ? "skipped" : "ran");
      },
    });
    const cron = (path: string, init: RequestInit = {}) => fetch(new Request(`${base}/_whippet/cron/${path}`, init));
    expect((await cron("0")).status).toBe(401);
    expect((await cron("0", { headers: { authorization: "Bearer wrong!" } })).status).toBe(401);
    expect((await cron("0", { method: "POST", headers: { authorization: "Bearer s3cret" } })).status).toBe(405);
    expect((await cron("9", { headers: { authorization: "Bearer s3cret" } })).status).toBe(404);
    expect((await cron("toString", { headers: { authorization: "Bearer s3cret" } })).status).toBe(404);
    const ok = await cron("0", { headers: { authorization: "Bearer s3cret" } });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ tasks: { cleanup: "ran", report: "skipped" } });
    expect(ran).toEqual(["cleanup 2026-12-31T03:00:00.000Z", "report 2026-12-31T03:00:00.000Z"]);
    const failed = await cron("1", { headers: { authorization: "Bearer s3cret" } });
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ tasks: { broken: "failed" } });
  });

  test("without CRON_SECRET nobody can start tasks", async () => {
    const fetch = vercelFetch(app(), { tasks: { 0: ["x"] }, env: {} });
    const response = await fetch(new Request(`${base}/_whippet/cron/0`, { headers: { authorization: "Bearer " } }));
    expect(response.status).toBe(401);
  });

  test("serveVercel creates the app without listening and marks the process serverless", async () => {
    const root = project({ "public/index.html": "<p>Prerendered</p>" });
    const saved = { serverless: Bun.env.WHIPPET_SERVERLESS, built: Bun.env.WHIPPET_BUILT_ROOT };
    try {
      const framework = {
        loadConfig: () => Promise.resolve({}),
        createApp: () => Promise.resolve(new Elysia().get("/dynamic", () => "dynamic")),
      };
      const handler = await serveVercel({ root, modules: {}, main: false }, { tasks: {} }, framework);
      expect(Bun.env.WHIPPET_SERVERLESS).toBe("1");
      expect(Bun.env.WHIPPET_BUILT_ROOT).toBe(root);
      expect(await (await handler.fetch(new Request("https://x.vercel.app/dynamic"))).text()).toBe("dynamic");
      // Prerendered pages are answered first, as by the listening server.
      expect(await (await handler.fetch(new Request("https://x.vercel.app/"))).text()).toBe("<p>Prerendered</p>");
    } finally {
      for (const [name, value] of [
        ["WHIPPET_SERVERLESS", saved.serverless],
        ["WHIPPET_BUILT_ROOT", saved.built],
      ] as const) {
        if (value === undefined) Reflect.deleteProperty(Bun.env, name);
        else Bun.env[name] = value;
      }
    }
  });

  test("serveLocally serves the handler on PORT", async () => {
    const server = serveLocally(
      { fetch: () => Promise.resolve(new Response("local")) },
      { PORT: "0", HOST: "127.0.0.1" },
    );
    try {
      expect(await (await fetch(server.url)).text()).toBe("local");
    } finally {
      await server.stop(true);
    }
  });

  test("serverless mode is read from the environment", () => {
    expect(isServerless({ WHIPPET_SERVERLESS: "1" })).toBe(true);
    expect(isServerless({})).toBe(false);
  });
});

describe("runScheduled", () => {
  test("runs a time once, and skips it when another holder has the lock", async () => {
    const held = new Set<string>();
    const lock = (name: string) => {
      if (held.has(name)) return Promise.resolve(null);
      held.add(name);
      return Promise.resolve({
        release: () => {
          held.delete(name);
          return Promise.resolve();
        },
        stopRenewing: () => undefined,
      });
    };
    const at = new Date("2026-12-31T03:00:00Z");
    const run = () => Promise.resolve(null);
    const logs: string[] = [];
    const log = (text: string) => void logs.push(text);
    expect(await runScheduled("cleanup", at, { lock, run, log })).toBe("ran");
    // The run's lock is kept after the run, so a second delivery of the same minute does nothing.
    expect(await runScheduled("cleanup", at, { lock, run, log })).toBe("skipped");
    held.add("tasks:other:running");
    expect(await runScheduled("other", at, { lock, run, log })).toBe("skipped");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("still running in another process");
    expect(await runScheduled("third", at, { lock, run, log, stopped: () => true })).toBe("skipped");
    expect(held.has("tasks:third:running")).toBe(false);
  });
});

describe("whippet build --preset", () => {
  test("parses and refuses combinations", () => {
    expect(parseDeployArgs(["--preset", "vercel"])).toEqual({
      mode: "server",
      prerender: false,
      rest: [],
      preset: "vercel",
    });
    expect(parseDeployArgs(["--preset"])).toBe("--preset needs one of: vercel.");
    expect(parseDeployArgs(["--preset", "netlify"])).toBe("Unknown --preset netlify. Use one of: vercel.");
    expect(parseDeployArgs(["--preset", "vercel", "--static"])).toContain("cannot be combined");
    expect(parseDeployArgs(["--preset", "vercel", "--compile"])).toContain("cannot be combined");
  });
});

const posix = (path: string): string => path.split(sep).join("/");
function tree(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => posix(relative(dir, join(entry.parentPath, entry.name))))
    .sort();
}

describe("runVercelBuild", () => {
  const SITE = {
    "app/pages/index.whip": "p Built page",
    "app/tasks/cleanup.ts": "export default { run: () => 'done' };\n",
    "whippet.config.ts":
      'export default { title: "Site", scheduledTasks: { "0 3 * * *": "cleanup" }, ' +
      'routeRules: { "/docs/**": { headers: { "x-docs": "yes" } } }, i18n: { locales: ["en", { code: "de" }, 3] } };\n',
    "public/style.css": "p { color: red }\n",
    "public/docs/index.html": "<p>Docs</p>\n",
    "vercel.json": '{ "bunVersion": "1.x", "regions": ["fra1"] }\n',
  };

  test("writes the Build Output API layout", async () => {
    const root = project(SITE);
    const logs: string[] = [];
    const errors: string[] = [];
    const log = (text: string) => void logs.push(text);
    const error = (text: string) => void errors.push(text);
    expect(await runVercelBuild({ root, framework: FAKE_FRAMEWORK, log, error })).toBe(0);
    const output = join(root, ".vercel", "output");
    const files = tree(output);
    expect(files.filter((file) => !file.startsWith("functions/__whippet.func/app/"))).toEqual([
      "config.json",
      "functions/__whippet.func/.vc-config.json",
      "functions/__whippet.func/index.mjs",
      "functions/__whippet.func/package.json",
      "functions/__whippet.func/public/docs/index.html",
      "functions/__whippet.func/public/style.css",
      "functions/__whippet.func/server.js",
      "functions/__whippet.func/server.js.map",
      "functions/__whippet.func/whippet.config.ts",
      "static/docs/index.html",
      "static/style.css",
    ]);
    expect(files.some((file) => /\.(?:br|gz|zst)$/.test(file))).toBe(false);
    const config: unknown = JSON.parse(readFileSync(join(output, "config.json"), "utf8"));
    expect(config).toMatchObject({
      version: 3,
      overrides: { "docs/index.html": { path: "docs" } },
      crons: [{ path: "/_whippet/cron/0", schedule: "0 3 * * *" }],
    });
    expect(JSON.stringify(config)).toContain('"x-docs":"yes"');
    expect(JSON.stringify(config)).toContain("^(?:/(?:en|de))?/docs(?:/.*)?/?$".replaceAll("\\", "\\\\"));
    const vc: unknown = JSON.parse(readFileSync(join(output, "functions/__whippet.func/.vc-config.json"), "utf8"));
    expect(vc).toMatchObject({ runtime: "bun1.x", regions: ["fra1"], handler: "index.mjs" });
    expect(logs.at(-1)).toContain("wrote .vercel/output/ with 2 static files and one Bun function");
    expect(errors).toEqual([]);
    // `dist/` is not touched: the function's build has its own folder.
    expect(existsSync(join(root, "dist"))).toBe(false);

    // The function, imported the way Vercel's launcher imports it, in a process of its own.
    writeFiles(root, {
      "probe.ts": `
const { default: handler } = await import(${JSON.stringify(join(output, "functions/__whippet.func/index.mjs"))});
const page = await handler.fetch(new Request("https://x.vercel.app/"));
const echo = await handler.fetch(new Request("https://x.vercel.app/echo", { method: "POST", body: "ping" }));
const data = await handler.fetch(new Request("https://x.vercel.app/data.json"));
const cron = await handler.fetch(new Request("https://x.vercel.app/_whippet/cron/0"));
console.log(JSON.stringify({
  page: [page.status, await page.text()],
  echo: [echo.status, await echo.text()],
  data: await data.json(),
  cron: cron.status,
  serverless: process.env.WHIPPET_SERVERLESS,
}));
process.exit(0);
`,
    });
    const proc = Bun.spawn([process.execPath, join(root, "probe.ts")], {
      cwd: root,
      env: { ...Bun.env, NODE_ENV: "" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const out = await new Response(proc.stdout).text();
    expect(await proc.exited, await new Response(proc.stderr).text()).toBe(0);
    const result = JSON.parse(out.trim().split("\n").at(-1) ?? "{}") as Record<string, unknown>;
    expect(result.page).toEqual([200, expect.stringContaining("Built page")]);
    expect(result.echo).toEqual([200, "ping"]);
    expect(result.data).toMatchObject({ dev: false, title: "Site", env: "production" });
    expect(result.cron).toBe(401);
    expect(result.serverless).toBe("1");
  }, 60_000);

  test("keeps the previous output when vercel.json or scheduledTasks are wrong", async () => {
    const root = project({ ...SITE, "vercel.json": '{ "bunVersion": "2.x" }' });
    const errors: string[] = [];
    const options = {
      root,
      framework: FAKE_FRAMEWORK,
      log: () => undefined,
      error: (text: string) => void errors.push(text),
    };
    expect(await runVercelBuild(options)).toBe(1);
    expect(errors[0]).toContain("bunVersion must be");
    // Another project: the config module of the first one is cached by this process.
    const other = project({
      ...SITE,
      "vercel.json": "{}",
      "whippet.config.ts": 'export default { title: "Site", scheduledTasks: { "0 0 30 2 *": "cleanup" } };\n',
    });
    expect(await runVercelBuild({ ...options, root: other })).toBe(1);
    expect(errors[1]).toContain("scheduledTasks");
    expect(existsSync(join(root, ".vercel"))).toBe(false);
    expect(existsSync(join(other, ".vercel"))).toBe(false);
  }, 60_000);

  test("a package the function would import at startup fails the build, naming it and its import chain", async () => {
    // prettier is left out of the bundle, and a function has no node_modules to find it in (decision 0880).
    const root = project({
      ...SITE,
      "app/tasks/pretty.ts": 'import { format } from "prettier";\nexport default { run: () => format("a", {}) };\n',
    });
    const errors: string[] = [];
    const error = (text: string) => void errors.push(text);
    expect(await runVercelBuild({ root, framework: FAKE_FRAMEWORK, log: () => undefined, error })).toBe(1);
    expect(errors[0]).toContain("imports packages a Vercel function cannot load");
    expect(errors[1]).toBe("  prettier, imported by .whippet/build/server.ts -> app/tasks/pretty.ts");
    expect(errors.at(-1)).toBe("whippet build: failed; .vercel/output/ was not changed.");
    expect(existsSync(join(root, ".vercel"))).toBe(false);
  }, 60_000);

  test("a failure while writing the output reports it and exits with 1", async () => {
    // `.vercel` as a file: nothing can be written below it.
    const root = project({ ...SITE, ".vercel": "not a folder" });
    const errors: string[] = [];
    const error = (text: string) => void errors.push(text);
    expect(await runVercelBuild({ root, framework: FAKE_FRAMEWORK, log: () => undefined, error })).toBe(1);
    expect(errors.at(-1)).toBe("whippet build: failed; .vercel/output/ was not changed.");
    expect(readFileSync(join(root, ".vercel"), "utf8")).toBe("not a folder");
  }, 60_000);

  test("the function's bundle, run directly, serves its handler for a local try", async () => {
    const root = project(SITE);
    expect(
      await runVercelBuild({ root, framework: FAKE_FRAMEWORK, log: () => undefined, error: () => undefined }),
    ).toBe(0);
    const proc = Bun.spawn([process.execPath, join(root, ".vercel/output/functions/__whippet.func/server.js")], {
      cwd: root,
      env: { ...Bun.env, PORT: "0", HOST: "127.0.0.1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    try {
      const reader = proc.stdout.pipeThrough(new TextDecoderStream()).getReader();
      let out = "";
      let url: string | undefined;
      while (url === undefined) {
        const { value, done } = await reader.read();
        if (done) throw new Error(`exited:\n${out}\n${await new Response(proc.stderr).text()}`);
        out += value;
        url = /Vercel function listening on (http:\/\/\S+)/.exec(out)?.[1];
      }
      const response = await fetch(new URL("/", url));
      expect(await response.text()).toContain("Built page");
    } finally {
      proc.kill();
      await proc.exited;
    }
  }, 60_000);
});
