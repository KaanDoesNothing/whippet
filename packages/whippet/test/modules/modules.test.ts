/**
 * Modules and layers (decisions 0430 to 0438): defineModule, config merging, head tags, layered route sources,
 * layer resolution, and a project with a base layer and a module served through createApp.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createApp } from "../../src/app";
import { loadConfig, type WhippetConfig } from "../../src/config";
import { watchWithLayers, listedLayers } from "../../src/cli/watch-layers";
import { defineModule, isModule, mergeConfig } from "../../src/modules/index";
import {
  builtContributions,
  builtLayers,
  importLayerConfig,
  layerFolder,
  resolveLayers,
} from "../../src/modules/layers";
import { isPlainObject } from "../../src/modules/merge";
import {
  builtPath,
  callHooks,
  layerServerEntry,
  projectAt,
  projectConfigAt,
  projectOf,
  resolvedConfig,
  resolveProject,
} from "../../src/modules/project";
import { componentsDirs, prepareCheck } from "../../src/modules/registry";
import { checkResolved } from "../../src/modules/unresolved";
import { scanApi } from "../../src/router/api-scan";
import { middlewareFiles } from "../../src/router/middleware";
import { scanConfiguredPages, scanPages } from "../../src/router/scan";
import { layeredFiles, staticFiles } from "../../src/router/static";
import { headTags, mergeHead, type HeadOptions } from "../../src/server/head-tags";
import { removeProject, writeFiles } from "../cli/helpers";

const SECRET = "s".repeat(32);
const roots: string[] = [];
// Inside the repository (under a git-ignored `.whippet/`), where the test run's `.whip` loader has its root.
const TEMP = join(import.meta.dir, ".whippet");
const project = (files: Record<string, string>): string => {
  mkdirSync(TEMP, { recursive: true });
  const root = mkdtempSync(join(TEMP, "project-"));
  writeFiles(root, files);
  roots.push(root);
  return root;
};
afterAll(() => {
  for (const root of roots) removeProject(root);
});

const errorOf = async (run: () => unknown): Promise<string> => {
  try {
    await run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "";
};

/** A module file for a temp project, which cannot import whippet-lang: the same shape defineModule returns. */
const moduleFile = (name: string, body: string): string =>
  `export default Object.assign(() => ({}), { meta: { name: ${JSON.stringify(name)}, configKey: ${JSON.stringify(name)} }, defaults: { id: "dev" }, setup(options, whippet) {\n${body}\n} });\n`;

const LAYOUT = "@doctype\nhtml\n  head\n    @whippetHead\n  body\n    @children\n";

describe("mergeConfig", () => {
  test("merges plain objects and replaces everything else", () => {
    const merged: object = mergeConfig<object>(
      { session: { maxAge: "8h", cookie: { name: "a" } }, list: [1, 2], keep: 1 },
      { session: { cookie: { secure: true } }, list: [3], gone: undefined },
    );
    expect(merged).toEqual({ session: { maxAge: "8h", cookie: { name: "a", secure: true } }, list: [3], keep: 1 });
    expect(isPlainObject(Object.create(null))).toBe(true);
    expect(isPlainObject(new Date())).toBe(false);
    expect(isPlainObject(null)).toBe(false);
  });
});

describe("defineModule", () => {
  test("returns a frozen module, callable with options", () => {
    const module = defineModule<{ id: string }>({ meta: { name: "x" }, setup: () => undefined });
    expect(Object.isFrozen(module)).toBe(true);
    expect(isModule(module)).toBe(true);
    expect(module({ id: "a" })).toEqual({ module, options: { id: "a" } });
    expect(module().options).toEqual({});
    expect(isModule({ meta: {}, setup: () => undefined })).toBe(false);
  });

  test("needs a name", () => {
    expect(() => defineModule({ meta: { name: "" }, setup: () => undefined })).toThrow(
      "whippet: modules: a module has no meta.name",
    );
  });
});

describe("headTags", () => {
  test("renders meta, link and script tags, escaped", () => {
    expect(
      headTags({
        meta: [{ name: "x", content: 'a"<b>' }],
        link: [{ rel: "icon", href: "/i.svg", crossorigin: "anonymous" }],
        script: [{ src: "https://cdn.example.com/a.js", defer: true, async: false }],
      }),
    ).toBe(
      '<meta name="x" content="a&quot;&lt;b&gt;"><link rel="icon" href="/i.svg" crossorigin="anonymous">' +
        '<script src="https://cdn.example.com/a.js" defer></script>',
    );
    expect(headTags(undefined)).toBe("");
    expect(headTags({ script: [{ src: "http://localhost:4000/x.js" }] })).toContain("localhost");
  });

  test("refuses inline code, unknown attributes and unsafe URLs", () => {
    const bad = (head: unknown) => () => headTags(head as HeadOptions);
    expect(bad({ script: [{ src: "/a.js", content: "alert(1)" }] })).toThrow("inline code is not allowed");
    expect(bad({ script: [{ src: "/a.js", onload: "x" }] })).toThrow('the attribute "onload" is not allowed');
    expect(bad({ script: [{ src: "javascript:alert(1)" }] })).toThrow("is not a site path or an https: URL");
    expect(bad({ link: [{ rel: "icon", href: "//evil.example/x" }] })).toThrow("not a site path");
    expect(bad({ link: [{ rel: "icon", href: "http://evil.example/x" }] })).toThrow("not a site path");
    expect(bad({ script: [{}] })).toThrow("script[0]: needs a src");
    expect(bad({ script: [null] })).toThrow("is not an object");
    expect(bad({ link: [{ rel: "icon" }] })).toThrow("link[0]: needs rel and href");
    expect(bad({ meta: [{ content: "x" }] })).toThrow("meta[0]: needs content and a name or property");
    expect(bad({ meta: [{ name: "x", content: 1 }] })).toThrow("needs content");
    expect(bad({ link: [{ rel: "icon", href: "/x", sizes: 3 }] })).toThrow("sizes must be a string");
  });

  test("mergeHead appends", () => {
    expect(
      mergeHead({ meta: [{ name: "a", content: "1" }] }, { meta: [{ name: "b", content: "2" }] }).meta,
    ).toHaveLength(2);
    expect(mergeHead(undefined, {})).toEqual({ meta: [], link: [], script: [] });
  });
});

describe("layered route sources", () => {
  const base = project({
    "app/pages/_layout.whip": LAYOUT,
    "app/pages/index.whip": "p base home",
    "app/pages/about.whip": "p base about",
    "app/pages/docs/guide.whip": "p guide",
    "app/api/hello.ts": "export const GET = () => 'base';\n",
    "app/middleware/a.ts": "export default () => undefined;\n",
    "public/a.txt": "base a",
    "public/b.txt": "base b",
  });
  const site = project({
    "app/pages/about.whip": "p site about",
    "app/api/hello.ts": "export const GET = () => 'site';\n",
    "public/a.txt": "site a",
    "extra/pages/stats.whip": "p stats",
    "modules/log.ts": "export default () => undefined;\n",
  });

  test("later folders win on the same path, and layouts carry over", () => {
    const table = scanPages([
      join(base, "app/pages"),
      join(site, "app/pages"),
      { path: "/admin/stats", file: join(site, "extra/pages/stats.whip") },
    ]);
    const files = Object.fromEntries(table.pages.map((page) => [page.path, page.file]));
    expect(files["/about"]).toBe(join(site, "app/pages/about.whip"));
    expect(files["/"]).toBe(join(base, "app/pages/index.whip"));
    expect(files["/admin/stats"]).toBe(join(site, "extra/pages/stats.whip"));
    expect(table.pages.find((page) => page.path === "/about")?.layouts).toEqual([join(base, "app/pages/_layout.whip")]);
    expect(table.dir).toBe(join(site, "app/pages"));
    expect(scanPages([{ path: "/", file: join(site, "extra/pages/stats.whip") }]).pages[0]?.path).toBe("/");
  });

  test("bad sources stop startup with the config key", () => {
    expect(() => scanPages([join(site, "extra")])).toThrow('the pages directory must be named "pages"');
    expect(() => scanPages([{ path: "stats", file: "/x.whip" }])).toThrow("whippet: pages: stats:");
    expect(() => scanPages([{ path: "/../x", file: "/x.whip" }])).toThrow("may not contain . or ..");
    expect(() => scanApi([{ path: "/beacon", file: "/x.ts" }])).toThrow("must start with /api/");
    expect(() => scanApi([join(site, "app/pages")])).toThrow('must be named "api"');
  });

  test("server routes, middleware and public folders layer too", async () => {
    const api = scanApi([join(base, "app/api"), join(site, "app/api"), { path: "/api/beacon", file: "/m/beacon.ts" }]);
    expect(api.routes.map((route) => [route.path, route.file])).toEqual([
      ["/api/beacon", resolve("/m/beacon.ts")],
      ["/api/hello", join(site, "app/api/hello.ts")],
    ]);
    expect(
      middlewareFiles([join(site, "modules/log.ts"), join(base, "app/middleware"), join(site, "nope.txt")]),
    ).toEqual([join(site, "modules/log.ts"), join(base, "app/middleware/a.ts")]);
    const serve = layeredFiles([staticFiles(join(base, "public")), staticFiles(join(site, "public"))]);
    expect(await (await serve(new Request("http://x/a.txt")))?.text()).toBe("site a");
    expect(await (await serve(new Request("http://x/b.txt")))?.text()).toBe("base b");
    expect(await serve(new Request("http://x/c.txt"))).toBeNull();
  });

  test("scanConfiguredPages reads a string, a list or the default folder", () => {
    expect(scanConfiguredPages({ pages: "app/pages" }, site)?.pages).toHaveLength(1);
    expect(scanConfiguredPages({ pages: [join(base, "app/pages"), "app/pages"] }, site)?.pages).toHaveLength(3);
    expect(scanConfiguredPages(null, base)?.pages).toHaveLength(3);
    expect(scanConfiguredPages({}, join(site, "extra"))).toBeNull();
  });
});

describe("layers", () => {
  test("resolves nested layers base first, once each, later entries winning", async () => {
    const root = project({
      "core/whippet.config.ts": "export default { head: { meta: [{ name: 'core', content: '1' }] } };\n",
      "base/whippet.config.ts": 'export default { extends: "../core" };\n',
      "theme/whippet.config.ts": "export default { extends: ['../core'] };\n",
      "site/whippet.config.ts": "export default { secret: '' };\n",
    });
    const layers = await resolveLayers(join(root, "site"), { extends: ["../base", "../theme"] });
    expect(layers.map((layer) => layer.root)).toEqual([join(root, "core"), join(root, "base"), join(root, "theme")]);
    expect(await importLayerConfig(join(root, "nothing"))).toEqual({});
  });

  test("names the problem: a cycle, a missing folder or package, a bad entry or config", async () => {
    const root = project({
      "a/whippet.config.ts": "export default { extends: ['../b'] };\n",
      "b/whippet.config.ts": "export default { extends: ['../a'] };\n",
      "c/whippet.config.ts": "export default 42;\n",
    });
    expect(await errorOf(() => resolveLayers(join(root, "a"), { extends: ["../b"] }))).toContain("is a cycle");
    expect(await errorOf(() => layerFolder("../missing", root))).toContain(
      'whippet: extends: "../missing" is not a folder',
    );
    expect(await errorOf(() => layerFolder("no-such-package-xyz", root))).toContain(
      "neither a folder nor an installed package",
    );
    expect(layerFolder("elysia", import.meta.dir)).toContain("elysia");
    expect(await errorOf(() => resolveLayers(root, { extends: [1] }))).toContain("every entry must be a path");
    expect(await errorOf(() => importLayerConfig(join(root, "c")))).toContain("has no config object");
    expect((await resolveLayers(root, {})).length).toBe(0);
  });

  test("a build's output lists its layers and module files in manifests", () => {
    const root = project({
      ".whippet/built-layers.json": JSON.stringify({ layers: [".whippet/layers/0", 3] }),
      ".whippet/built-modules.json": JSON.stringify({ contributions: [{ module: "m", key: "k" }, { module: 1 }] }),
    });
    expect(builtLayers(root)).toEqual([join(root, ".whippet/layers/0")]);
    expect(builtContributions(root)).toEqual([{ module: "m", key: "k" }]);
    const other = project({
      ".whippet/built-layers.json": "{}",
      ".whippet/built-modules.json": "[]",
    });
    expect(builtLayers(other)).toBeNull();
    expect(builtContributions(other)).toBeNull();
    expect(builtLayers(join(other, "none"))).toBeNull();
  });
});

describe("a project with a base layer and a module", () => {
  const root = project({
    "base/whippet.config.ts":
      "export default { secret: 'base layer secret', session: { maxAge: '2h' }, head: { meta: [{ name: 'from', content: 'base' }] }, modules: ['./modules/extra.ts'] };\n",
    "base/modules/extra.ts": moduleFile(
      "extra",
      "whippet.addHead({ meta: [{ name: 'extra', content: options.id }] });",
    ),
    "base/app/pages/_layout.whip": LAYOUT,
    "base/app/pages/index.whip": "p base home",
    "base/app/pages/about.whip": "p base about",
    "base/app/api/hello.ts": "export const GET = () => ({ from: 'base' });\n",
    "base/app/server.ts": "export default (app) => app.get('/from-base-server', () => 'base server');\n",
    "base/app/components/Card.whip": "p card",
    "base/public/base.txt": "from base",
    "site/whippet.config.ts": [
      "export default {",
      `  secret: ${JSON.stringify(SECRET)},`,
      "  extends: ['../base'],",
      "  analytics: { id: 'from-config' },",
      "  modules: ['./modules/analytics.ts', ['./modules/extra.ts', { id: 'site' }]],",
      "};",
      "",
    ].join("\n"),
    "site/modules/extra.ts": moduleFile(
      "extra",
      "whippet.addHead({ meta: [{ name: 'extra', content: options.id }] });",
    ),
    "site/modules/analytics.ts": moduleFile(
      "analytics",
      [
        "whippet.addHead({ script: [{ src: '/analytics.js', defer: true }] });",
        "whippet.addApiRoute({ path: '/api/beacon', file: import.meta.dir + '/beacon.ts' });",
        "whippet.addPage({ path: '/stats', file: import.meta.dir + '/pages/stats.whip' });",
        "whippet.addPagesDir(import.meta.dir + '/pages');",
        "whippet.addPublicDir(import.meta.dir + '/public');",
        "whippet.addMiddleware(import.meta.dir + '/mw.ts');",
        "whippet.addComponentsDir(import.meta.dir + '/components', { prefix: 'An' });",
        "whippet.addComponentsDir(import.meta.dir + '/more');",
        "whippet.addPlugin((app) => app.get('/plugin', () => 'plugin ' + options.id));",
        "whippet.addPlugin(new (whippet.config.ElysiaClass)().get('/instance', () => 'instance'));",
        "whippet.extendConfig({ session: { maxAge: '9h', rolling: true } });",
        "whippet.extendConfig((config) => ({ ...config, marker: whippet.layers.length }));",
        "whippet.addTemplate({ filename: 'analytics/id.txt', contents: () => options.id });",
        "whippet.addTemplate({ filename: 'analytics/fixed.txt', contents: 'fixed' });",
        "whippet.addTypes('declare const analyticsId: string;');",
        "whippet.hook('modules:done', (config) => { globalThis.__modulesDone = config.marker; });",
        "whippet.hook('app:created', () => { globalThis.__appCreated = true; });",
        "whippet.hook('prerender:routes', (routes) => { routes.paths.push('/extra'); });",
      ].join("\n"),
    ),
    "site/modules/beacon.ts": "export const GET = () => ({ beacon: true });\n",
    "site/modules/mw.ts":
      "export default ({ request }) => new URL(request.url).searchParams.has('block') ? new Response('no', { status: 403 }) : undefined;\n",
    "site/modules/pages/stats.whip": "p stats",
    "site/modules/pages/extra.whip": "p module extra",
    "site/modules/public/analytics.js": "console.log(1);\n",
    "site/app/pages/about.whip": "p site about",
  });
  const site = join(root, "site");

  test("loadConfig applies layers and modules; createApp serves everything", async () => {
    const imported: unknown = await import(join(site, "whippet.config.ts"));
    const raw: unknown = Reflect.get(imported as object, "default");
    Reflect.set(raw as object, "ElysiaClass", Elysia);
    const config = await loadConfig(site);
    expect(await loadConfig(site)).toBe(config);
    expect(Reflect.get(config, "modules")).toBeUndefined();
    expect(Reflect.get(config, "extends")).toBeUndefined();
    expect(config.session).toEqual({ maxAge: "2h", rolling: true });
    expect(config.secret).toBe(SECRET);
    expect(Reflect.get(config, "marker")).toBe(2);
    expect(Reflect.get(globalThis, "__modulesDone")).toBe(2);
    expect(config.head?.meta?.map((meta) => meta.content)).toEqual(["base", "site"]);
    expect(projectConfigAt(site)).toBe(config);
    expect(projectAt(site)?.moduleFiles).toEqual([join(site, "modules/analytics.ts"), join(site, "modules/extra.ts")]);

    const app = await createApp(config, { root: site });
    const get = async (path: string) => app.handle(new Request(`http://localhost${path}`));
    const home = await (await get("/")).text();
    expect(home).toContain("base home");
    expect(home).toContain('<meta name="from" content="base">');
    expect(home).toContain('<script src="/analytics.js" defer></script>');
    expect(await (await get("/about")).text()).toContain("site about");
    expect(await (await get("/stats")).text()).toContain("stats");
    expect(await (await get("/extra")).text()).toContain("module extra");
    expect(await (await get("/base.txt")).text()).toBe("from base");
    expect(await (await get("/analytics.js")).text()).toContain("console.log");
    expect(await (await get("/api/hello")).json()).toEqual({ from: "base" });
    expect(await (await get("/api/beacon")).json()).toEqual({ beacon: true });
    expect(await (await get("/plugin")).text()).toBe("plugin from-config");
    expect(await (await get("/instance")).text()).toBe("instance");
    expect((await get("/about?block=1")).status).toBe(403);
    expect(Reflect.get(globalThis, "__appCreated")).toBe(true);

    expect(layerServerEntry(config)).toBe(join(root, "base/app/server.ts"));
    expect(readFileSync(join(site, ".whippet/analytics/id.txt"), "utf8")).toBe("from-config");
    expect(readFileSync(join(site, ".whippet/modules.d.ts"), "utf8")).toContain("declare const analyticsId");
    const listed: unknown = JSON.parse(readFileSync(join(site, ".whippet/layers.json"), "utf8"));
    expect(Reflect.get(listed as object, "layers")).toEqual([join(root, "base"), site]);
    expect(await componentsDirs(site)).toEqual([
      { dir: join(root, "base/app/components") },
      { dir: join(site, "modules/components"), prefix: "An" },
      { dir: join(site, "modules/more") },
    ]);
    const routes = { paths: ["/"] };
    await callHooks(config, "prerender:routes", routes);
    expect(routes.paths).toEqual(["/", "/extra"]);
    expect(listedLayers(site)).toEqual([join(root, "base")]);
    expect(await prepareCheck(site)).toBeNull();
  });

  test("builtPath places files of the project, its layers and nothing else", async () => {
    const config = await loadConfig(site);
    const resolved = projectOf(config);
    if (resolved === null) throw new Error("not resolved");
    expect(builtPath(resolved, join(site, "app/pages/about.whip"))).toBe("app/pages/about.whip");
    expect(builtPath(resolved, join(root, "base/app/pages/index.whip"))).toBe(".whippet/layers/0/app/pages/index.whip");
    expect(builtPath(resolved, join(root, "elsewhere.ts"))).toBeNull();
  });
});

describe("module errors and edge cases", () => {
  test("a failing setup names the module", async () => {
    const boom = defineModule({
      meta: { name: "boom" },
      setup() {
        throw new Error("no key");
      },
    });
    const thrown = defineModule({
      meta: { name: "thrown" },
      setup() {
        // A module may throw anything; the message must still name it.
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw "text";
      },
    });
    const root = project({});
    expect(await errorOf(() => createApp({ secret: SECRET, modules: [boom] }, { root }))).toBe(
      "whippet: modules: boom: setup failed: no key. Fix the module's options, or remove it.",
    );
    expect(await errorOf(() => resolveProject({ secret: SECRET, modules: [thrown()] }, root))).toContain("text");
  });

  test("bad entries and templates are refused", async () => {
    const root = project({ "notmodule.ts": "export default 1;\n" });
    const escape = defineModule({
      meta: { name: "escape" },
      setup(_options, whippet) {
        whippet.addTemplate({ filename: "../x", contents: "" });
      },
    });
    const config = (modules: unknown): WhippetConfig => ({ secret: SECRET, modules }) as WhippetConfig;
    expect(await errorOf(() => resolveProject(config(["some-package"]), root))).toContain("is not a file path");
    expect(await errorOf(() => resolveProject(config([42]), root))).toContain("an entry is not a module");
    expect(await errorOf(() => resolveProject(config(["./notmodule.ts"]), root))).toContain(
      "does not default-export a module",
    );
    expect(await errorOf(() => resolveProject(config([escape]), root))).toContain("is not a path inside .whippet/");
  });

  test("the later of two modules with one name runs, with merged options", async () => {
    const seen: unknown[] = [];
    const named = (tag: string) =>
      defineModule<{ tag: string; level: number }>({
        meta: { name: "same", configKey: "same" },
        defaults: () => ({ level: 1 }),
        setup: (options) => {
          seen.push({ ...options, from: tag });
        },
      });
    const root = project({});
    await resolveProject(
      { secret: SECRET, same: { level: 2 }, modules: [named("a"), named("b")({ tag: "x" })] } as WhippetConfig,
      root,
    );
    expect(seen).toEqual([{ level: 2, tag: "x", from: "b" }]);
  });

  test("a plain config passes through, and whippet() refuses unapplied keys", async () => {
    const config: WhippetConfig = { secret: SECRET };
    expect(await resolveProject(config, project({}))).toBe(config);
    expect(await resolvedConfig(42, "/")).toBe(42);
    expect(projectOf(config)).toBeNull();
    expect(projectOf(null)).toBeNull();
    expect(projectAt("/nowhere")).toBeNull();
    expect(projectConfigAt("/nowhere")).toBeNull();
    expect(layerServerEntry(config)).toBeNull();
    await callHooks(config, "build:before", { root: "/", outdir: "/dist" });
    expect(() => {
      checkResolved({ modules: [] });
    }).not.toThrow();
    expect(() => {
      checkResolved({ extends: "../base" });
    }).toThrow("whippet: extends: the whippet() plugin does not apply");
    expect(await prepareCheck(project({}))).toBeNull();
    expect(await prepareCheck(project({ "whippet.config.ts": "export default 1;\n" }))).toContain(
      "must export default",
    );
    expect(await componentsDirs(project({}))).toEqual([]);
  });

  test("a built app takes module files from its manifest", async () => {
    const root = project({
      ".whippet/built-layers.json": JSON.stringify({ layers: [] }),
      ".whippet/built-modules.json": JSON.stringify({ contributions: [{ module: "m", key: "x/pages" }] }),
    });
    const pagesDir = defineModule({
      meta: { name: "m" },
      setup: (_options, whippet) => {
        whippet.addPagesDir("/somewhere/else/pages");
      },
    });
    const config = await resolveProject({ secret: SECRET, modules: [pagesDir] }, root);
    expect(config.pages).toEqual([join(root, "x/pages")]);
    expect(existsSync(join(root, ".whippet/layers.json"))).toBe(false);
    const again = project({
      ".whippet/built-layers.json": JSON.stringify({ layers: [] }),
      ".whippet/built-modules.json": JSON.stringify({ contributions: [] }),
    });
    expect(await errorOf(() => resolveProject({ secret: SECRET, modules: [pagesDir] }, again))).toContain(
      "named a file the build did not record",
    );
  });
});

describe("watching layers in development", () => {
  test("watches the listed layer folders outside the project", () => {
    const root = project({ "site/a.ts": "", "base/b.ts": "" });
    const site = join(root, "site");
    expect(listedLayers(site)).toEqual([]);
    mkdirSync(join(site, ".whippet"), { recursive: true });
    writeFileSync(join(site, ".whippet/layers.json"), "{not json");
    expect(listedLayers(site)).toEqual([]);
    writeFileSync(join(site, ".whippet/layers.json"), JSON.stringify({ layers: "x" }));
    expect(listedLayers(site)).toEqual([]);
    writeFileSync(
      join(site, ".whippet/layers.json"),
      JSON.stringify({ layers: [join(root, "base"), site, join(root, "gone"), 1] }),
    );
    expect(listedLayers(site)).toEqual([join(root, "base")]);
    const watcher = watchWithLayers(site, () => undefined, 10);
    watcher.refresh();
    watcher.refresh();
    watcher.stop();
  });
});
