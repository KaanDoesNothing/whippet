/**
 * DevTools pieces on their own (decisions 0440 to 0444): the trace, the dev server's endpoints and guards, the app
 * process's data endpoint, and the proof that production never serves or bundles the panel.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DEVTOOLS_DATA_PATH, DEVTOOLS_TOKEN_ENV, DEVTOOLS_TOKEN_HEADER, devtoolsData } from "../../src/devtools/child";
import {
  actionOf,
  createDevtools,
  isLocalRequest,
  LOG_LIMIT,
  panelBundle,
  projectFileFor,
} from "../../src/devtools/server";
import {
  disableTracing,
  enableTracing,
  findTrace,
  nestLayouts,
  preview,
  projectFile,
  recordRoutes,
  serverTiming,
  traceComponent,
  traceLoad,
  tracedRoutes,
  traceRender,
  traceRequest,
  TRACE_LIMIT,
  tracing,
  type Trace,
} from "../../src/devtools/trace";
import { clearDevtoolsSections } from "../../src/devtools/sections";
import { writeFiles } from "../cli/helpers";

afterEach(() => {
  disableTracing();
});

const ROOT = join(import.meta.dir, "fixture-root");
const info = (url = "http://localhost/users/1") => ({
  request: new Request(url),
  route: "/users/:id",
  file: join(ROOT, "app/pages/users/[id].whip"),
  layouts: [join(ROOT, "app/pages/_layout.whip")],
  params: { id: "1" },
  query: {},
});
const timingId = (response: Response): string =>
  /trace;desc="([^"]+)"/.exec(response.headers.get("server-timing") ?? "")?.[1] ?? "";

describe("trace", () => {
  test("is off until enabled: hooks only call through", async () => {
    expect(tracing()).toBe(false);
    const response = await traceRequest(info(), () => Promise.resolve(new Response("x")));
    expect(response.headers.get("server-timing")).toBeNull();
    expect(await traceLoad("f", () => Promise.resolve(1))).toBe(1);
    expect(await traceRender(() => Promise.resolve(2))).toBe(2);
    expect(await traceComponent({ name: "A", id: "a" }, false, () => Promise.resolve(3))).toBe(3);
    recordRoutes({ pages: [{ path: "/", file: "x" }], api: [], middleware: [] });
    expect(tracedRoutes().pages).toEqual([]);
    expect(projectFile("/elsewhere/x.whip")).toBe("/elsewhere/x.whip");
  });

  test("records the route, loads, render and component tree, and adds Server-Timing", async () => {
    enableTracing(ROOT);
    const response = await traceRequest(info("http://localhost/users/1?tab=a"), async () => {
      await traceLoad(join(ROOT, "app/pages/_layout.whip"), () => Promise.resolve({ user: { at: new Date(0) } }));
      await traceRender(() =>
        traceComponent({ name: "Page", id: "app/pages/users/[id]" }, false, () =>
          traceComponent({ name: "Counter", id: "app/components/Counter" }, true, () => Promise.resolve("")),
        ),
      );
      await traceComponent({ name: "Layout", id: "app/pages/_layout" }, false, () => Promise.resolve(""));
      return new Response("ok");
    });
    const id = timingId(response);
    expect(response.headers.get("server-timing")).toMatch(/^load;dur=[\d.]+;desc="@route loads", render;dur=/);
    const trace = findTrace(id);
    expect(trace?.url).toBe("/users/1?tab=a");
    expect(trace?.file).toBe("app/pages/users/[id].whip");
    expect(trace?.loads[0]).toMatchObject({
      file: "app/pages/_layout.whip",
      data: { user: { at: "1970-01-01T00:00:00.000Z" } },
    });
    // The page arrives first and the layout after it; the tree shows the layout around the page.
    expect(trace?.components.map((node) => node.name)).toEqual(["Layout"]);
    expect(trace?.components[0]?.children[0]?.children[0]).toMatchObject({ name: "Counter", live: true });
    expect(findTrace("nope")).toBeNull();
  });

  test("keeps the latest traces only, and survives immutable headers", async () => {
    enableTracing(ROOT);
    const first = timingId(await traceRequest(info(), () => Promise.resolve(new Response("a"))));
    for (let i = 0; i < TRACE_LIMIT; i++) await traceRequest(info(), () => Promise.resolve(new Response("b")));
    expect(findTrace(first)).toBeNull();
    const fetched = await traceRequest(info(), () => Promise.resolve(Response.redirect("http://localhost/", 302)));
    expect(fetched.status).toBe(302);
  });

  test("lists routes relative to the project", () => {
    enableTracing(ROOT);
    recordRoutes({
      pages: [{ path: "/", file: join(ROOT, "app/pages/index.whip") }],
      api: [{ path: "/api/x", file: join(ROOT, "app/api/x.ts") }],
      middleware: [join(ROOT, "app/middleware/a.ts")],
    });
    expect(tracedRoutes()).toEqual({
      pages: [{ path: "/", file: "app/pages/index.whip" }],
      api: [{ path: "/api/x", file: "app/api/x.ts" }],
      middleware: ["app/middleware/a.ts"],
    });
  });

  test("previews any value as JSON", () => {
    class Thing {
      readonly kind = "thing";
    }
    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic.self = cyclic;
    expect(
      preview({
        n: null,
        s: "x".repeat(2001),
        u: undefined,
        b: 10n,
        f: () => 1,
        sym: Symbol("s"),
        bad: new Date(Number.NaN),
        thing: new Thing(),
        map: new Map(),
        list: Array.from({ length: 51 }, (_, i) => i),
        deep: { a: { b: { c: { d: { e: [1] } } } } },
        cyclic,
        bare: Object.create(null) as object,
      }),
    ).toMatchObject({
      n: null,
      s: `${"x".repeat(2000)}…`,
      u: "[undefined]",
      b: "10n",
      f: "[Function]",
      sym: "Symbol(s)",
      bad: "[Invalid Date]",
      thing: "[Thing]",
      map: "[Map]",
      deep: { a: { b: { c: { d: "[Object]" } } } },
      cyclic: { a: 1, self: "[Circular]" },
      bare: {},
    });
    const wide = Object.fromEntries(Array.from({ length: 52 }, (_, i) => [`k${String(i)}`, i]));
    expect(preview(wide)).toMatchObject({ "…": "2 more" });
    expect((preview(Array.from({ length: 51 }, () => 0)) as unknown[]).at(-1)).toBe("… 1 more");
    expect(preview([[[[[[1]]]]]])).toEqual([[[[["[Array]"]]]]]);
  });

  test("nests layouts only when the tree has exactly the page and its layouts", () => {
    const node = (name: string) => ({ name, id: name, live: false, ms: 0, children: [] });
    const trace = { layouts: ["a"], components: [node("Page"), node("Layout"), node("Extra")] } as unknown as Trace;
    nestLayouts(trace);
    expect(trace.components).toHaveLength(3);
    expect(serverTiming({ ...trace, loads: [], renderMs: 1, totalMs: 2, id: "x" })).toBe(
      'load;dur=0;desc="@route loads", render;dur=1, total;dur=2, trace;desc="x"',
    );
  });
});

describe("dev server endpoints", () => {
  const address = { requestIP: () => ({ address: "127.0.0.1", family: "IPv4", port: 1 }) };
  const remote = { requestIP: () => ({ address: "10.0.0.2", family: "IPv4", port: 1 }) };
  const local = (path: string, init: RequestInit = {}) =>
    new Request(`http://localhost:3000${path}`, {
      ...init,
      headers: { host: "localhost:3000", ...(init.headers as Record<string, string> | undefined) },
    });

  test("guards: loopback address, local host, same origin", () => {
    expect(isLocalRequest(local("/"), "127.0.0.1")).toBe(true);
    expect(isLocalRequest(local("/"), "::1")).toBe(true);
    expect(isLocalRequest(local("/"), null)).toBe(false);
    expect(isLocalRequest(local("/"), "192.168.1.2")).toBe(false);
    expect(isLocalRequest(local("/", { headers: { host: "evil.test" } }), "127.0.0.1")).toBe(false);
    expect(isLocalRequest(local("/", { headers: { "sec-fetch-site": "same-site" } }), "127.0.0.1")).toBe(false);
    expect(isLocalRequest(local("/", { headers: { "sec-fetch-site": "none" } }), "127.0.0.1")).toBe(true);
    expect(isLocalRequest(local("/", { headers: { origin: "http://localhost:3000" } }), "127.0.0.1", true)).toBe(true);
    expect(isLocalRequest(local("/", { headers: { origin: "http://localhost:4000" } }), "127.0.0.1")).toBe(false);
    expect(isLocalRequest(local("/"), "127.0.0.1", true)).toBe(false);
  });

  test("opens only files inside the project", () => {
    const root = mkdtempSync(join(import.meta.dir, ".open-"));
    try {
      writeFiles(root, { "app/components/Card.whip": "p", "app/pages/docs/a.md": "# A", "app/x.ts": "" });
      expect(projectFileFor(root, "app/components/Card")).toEndWith("Card.whip");
      expect(projectFileFor(root, "app/pages/index#Row")).toBeNull();
      expect(projectFileFor(root, "app/pages/docs/a")).toEndWith("a.md");
      expect(projectFileFor(root, "app/x.ts")).toEndWith("x.ts");
      expect(projectFileFor(root, "app")).toBeNull();
      expect(projectFileFor(root, "../devtools.test.ts")).toBeNull();
      expect(projectFileFor(root, "")).toBeNull();
      expect(projectFileFor(join(root, "missing"), "x")).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("reads actions from the runtime's request body", () => {
    const snapshot = `${Buffer.from(JSON.stringify({ c: "app/components/Counter", i: "i1" })).toString("base64url")}.sig`;
    const body = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).buffer;
    expect(actionOf("POST", "application/json", body({ snapshot, action: "add" }))).toEqual({
      component: "app/components/Counter",
      instance: "i1",
      name: "add",
    });
    expect(actionOf("GET", "application/json", null)).toBeNull();
    expect(actionOf("POST", "text/plain", body({}))).toBeNull();
    expect(actionOf("POST", "application/json", new TextEncoder().encode("{").buffer)).toBeNull();
    expect(actionOf("POST", "application/json", body(1))).toBeNull();
    expect(actionOf("POST", "application/json", body({ snapshot: "%%.x", action: "add" }))).toBeNull();
    expect(actionOf("POST", "application/json", body({ snapshot: 1, action: "add" }))).toBeNull();
    const notObject = `${Buffer.from("1").toString("base64url")}.sig`;
    expect(actionOf("POST", "application/json", body({ snapshot: notObject, action: "add" }))).toBeNull();
  });

  test("serves the panel, its state and the open endpoint; logs requests", async () => {
    const root = mkdtempSync(join(import.meta.dir, ".open-"));
    writeFiles(root, { "app/pages/index.whip": "p" });
    const opened: [string, number][] = [];
    const devtools = createDevtools({
      root,
      problems: () => [{ title: "a.whip", text: "error" }],
      appPort: () => null,
      open: (path, line) => opened.push([path, line]),
    });
    try {
      expect(devtools.env[DEVTOOLS_TOKEN_ENV]).toMatch(/^[\w-]{32}$/);
      expect(
        (await devtools.handle(local("/__whippet/devtools/panel.css"), address)).headers.get("content-type"),
      ).toContain("text/css");
      expect((await devtools.handle(local("/__whippet/devtools/state"), remote)).status).toBe(403);
      expect((await devtools.handle(local("/__whippet/devtools/other"), address)).status).toBe(404);
      const state: unknown = await (await devtools.handle(local("/__whippet/devtools/state"), address)).json();
      expect(state).toMatchObject({ problems: [{ title: "a.whip" }], trace: null, routes: null, requests: [] });

      const post = (body: string, type = "application/json") =>
        devtools.handle(
          local("/__whippet/devtools/open", {
            method: "POST",
            body,
            headers: { origin: "http://localhost:3000", "content-type": type },
          }),
          address,
        );
      expect((await post('{"file":"app/pages/index","line":3}')).status).toBe(204);
      expect((await post('{"file":"app/pages/index"}')).status).toBe(204);
      expect(opened.map(([, line]) => line)).toEqual([3, 1]);
      expect((await post("{")).status).toBe(400);
      expect((await post("x", "text/plain")).status).toBe(415);
      expect((await post('{"file":"../../x"}')).status).toBe(404);
      expect((await post("[]")).status).toBe(404);

      const html = new Response("<p>", { headers: { "content-type": "text/html", "server-timing": "total;dur=1" } });
      for (let i = 0; i < LOG_LIMIT + 2; i++) devtools.observe(local("/"), null, html, 1.234);
      devtools.observe(local("/api/x"), null, new Response("{}"), 1);
      devtools.observe(local("/app.js"), null, new Response(""), 1);
      expect(devtools.log()).toHaveLength(LOG_LIMIT);
      expect(devtools.log().at(-1)).toMatchObject({ kind: "api", path: "/api/x" });
      expect(devtools.log()[0]).toMatchObject({ kind: "page", ms: 1.23, timing: "total;dur=1" });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("asks the app process for the trace and the routes, and copes when it is gone", async () => {
    const app = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("no", { status: 403 }) });
    let port = app.port ?? null;
    const devtools = createDevtools({ root: ROOT, problems: () => null, appPort: () => port });
    try {
      const refused: unknown = await (await devtools.handle(local("/__whippet/devtools/state"), address)).json();
      expect(refused).toMatchObject({ trace: null, routes: null, problems: [] });
      const script = await devtools.handle(local("/__whippet/devtools/panel.js"), address);
      expect(script.headers.get("content-type")).toContain("text/javascript");
    } finally {
      await app.stop(true);
    }
    port = 1;
    const gone: unknown = await (await devtools.handle(local("/__whippet/devtools/state"), address)).json();
    expect(gone).toMatchObject({ routes: null });
  });

  test("bundles the panel for the browser", async () => {
    const code = await panelBundle();
    expect(code).toContain("Shift+Alt+D");
    expect(code).not.toContain("innerHTML");
  });
});

describe("the app process's data endpoint", () => {
  test("needs the token", async () => {
    // Sections are registered process-wide (the jobs and email modules add theirs when an app starts); an app
    // from an earlier test file may have left some.
    clearDevtoolsSections();
    const url = `http://127.0.0.1${DEVTOOLS_DATA_PATH}`;
    expect(devtoolsData(new Request("http://127.0.0.1/other"), "t")).toBeNull();
    expect((await devtoolsData(new Request(url), "t"))?.status).toBe(403);
    expect((await devtoolsData(new Request(url, { headers: { [DEVTOOLS_TOKEN_HEADER]: "t" } }), ""))?.status).toBe(403);
    const ok = devtoolsData(new Request(`${url}?trace=x`, { headers: { [DEVTOOLS_TOKEN_HEADER]: "t" } }), "t");
    expect(await (await ok)?.json()).toEqual({
      trace: null,
      routes: { pages: [], api: [], middleware: [] },
      sections: {},
      // The request's spans for the waterfall (decision 0729): none without a trace.
      waterfall: [],
    });
    const none = devtoolsData(new Request(url, { headers: { [DEVTOOLS_TOKEN_HEADER]: "t" } }), "t");
    const empty: unknown = await (await none)?.json();
    expect(empty).toMatchObject({ trace: null });
  });
});

describe("never in production", () => {
  test("the server code a production app runs contains no panel and no DevTools endpoint", async () => {
    const result = await Bun.build({
      entrypoints: [join(import.meta.dir, "../../src/app.ts"), join(import.meta.dir, "../../src/cli/start.ts")],
      target: "bun",
      minify: true,
      packages: "external",
    });
    expect(result.success).toBe(true);
    const code = (await Promise.all(result.outputs.map((output) => output.text()))).join("\n");
    expect(code).not.toContain("__whippet/devtools");
    expect(code).not.toContain("Whippet DevTools");
    expect(code).not.toContain(DEVTOOLS_TOKEN_ENV);
  });
});
