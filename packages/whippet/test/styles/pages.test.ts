/**
 * Component styles through file routes and the Elysia plugin (decisions 0150 to 0154): scoped styles in the head
 * in development, extracted and linked stylesheets after `whippet build`, and Tailwind.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runBuild } from "../../src/cli/build";
import { scopeAttribute } from "../../src/compiler/index";
import { whippet, type WhippetOptions } from "../../src/elysia";
import type { Context } from "../../src/index";
import { createPageStyles } from "../../src/styles/page";
import { pageKey, readManifest, styleFileName } from "../../src/styles/manifest";
import { removeProject } from "../cli/helpers";
import Card from "./fixtures/site/app/components/Card.whip";

const SECRET = "x".repeat(32);
const SITE = join(import.meta.dir, "fixtures/site");
const TAILWIND = join(import.meta.dir, "fixtures/tailwind");
const emptyContext = (): Context => Object.create(null) as Context;
// Component ids are relative to the loader's root, the repository, in these tests.
const ID = "packages/whippet/test/styles/fixtures/site/app";
const THEME = ":root {\n  --accent: teal;\n}";
const attr = (path: string) => `[${scopeAttribute(`${ID}/${path}`)}]`;

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
});

function app(overrides: Partial<WhippetOptions> = {}) {
  return new Elysia().use(
    whippet({
      secret: SECRET,
      context: emptyContext,
      identity: () => "guest",
      production: false,
      root: SITE,
      pages: "app/pages",
      ...overrides,
    }),
  );
}

async function get(target: { handle(request: Request): Promise<Response> }, path: string) {
  const response = await target.handle(new Request(`http://localhost${path}`));
  return { status: response.status, body: await response.text() };
}

const headOf = (html: string) => /<head>(.*)<\/head>/s.exec(html)?.[1] ?? "";

describe("development", () => {
  const dev = app();

  test("a page's head holds its layout's, its components' and its own styles, in order", async () => {
    const { body } = await get(dev, "/");
    expect(headOf(body)).toBe(
      `<title>Styles</title><style>${THEME}\n` +
        "body { margin: 0; }\n" +
        `.card${attr("components/Card")} { border: 1px solid var(--accent); }\n` +
        `.grid${attr("pages/index")} {\n  gap: 1rem;\n}</style>`,
    );
    expect(body).toContain(
      `<div ${attr("pages/index").slice(1, -1)} class="grid"><div ${attr("components/Card").slice(1, -1)} class="card">`,
    );
    // Slot content belongs to the page that wrote it.
    expect(body).toContain(`<p ${attr("pages/index").slice(1, -1)}>Inside</p>`);
  });

  test("a page without styles gets its layout's; the 404 page gets its own", async () => {
    expect(headOf((await get(dev, "/plain")).body)).toBe(
      `<title>Styles</title><style>${THEME}\nbody { margin: 0; }</style>`,
    );
    const missing = await get(dev, "/nope");
    expect(missing.status).toBe(404);
    expect(headOf(missing.body)).toContain(`.missing${attr("pages/404")} { color: red; }</style>`);
  });

  test("render() in a hand-written route inlines styles too", async () => {
    const custom = app().get("/card", ({ render }) => render(Card, { title: "x" }));
    expect((await get(custom, "/card")).body).toContain(`<div ${attr("components/Card").slice(1, -1)} class="card">`);
  });

  test("Tailwind is built once and added before the component styles", async () => {
    const tailwind = app({ root: TAILWIND, tailwind: true });
    const { body } = await get(tailwind, "/");
    expect(body).toContain(".text-red-500");
    expect(body).toContain(".underline");
    expect(body).not.toContain(".bg-brand");
    const custom = app({ root: TAILWIND, tailwind: { input: "app/tailwind.css" } });
    const second = (await get(custom, "/")).body;
    expect(second).toContain(".from-input");
    expect(second).toContain("--color-brand: #0f766e");
  }, 30_000);

  test("a failing Tailwind build is a server error and is retried", async () => {
    const broken = app({ root: TAILWIND, tailwind: { input: "app/missing.css" } });
    expect((await get(broken, "/")).status).toBe(500);
    expect((await get(broken, "/")).status).toBe(500);
  });
});

describe("whippet build", () => {
  test("extracts one hashed stylesheet per page, and production links and serves it", async () => {
    const root = mkdtempSync(join(tmpdir(), "whippet-styles-"));
    roots.push(root);
    cpSync(SITE, root, { recursive: true });
    const log: string[] = [];
    expect(await runBuild({ root, log: (t) => log.push(t), error: (t) => log.push(t) })).toBe(0);
    expect(log).toContain("whippet build: 3 stylesheets extracted");
    const dist = join(root, "dist");
    const manifest = await readManifest(dist);
    expect(Object.keys(manifest?.pages ?? {}).sort()).toEqual([
      "app/pages/404.whip",
      "app/pages/index.whip",
      "app/pages/plain.whip",
    ]);
    const [indexSheet] = manifest?.pages["app/pages/index.whip"] ?? [];
    const css = readFileSync(join(dist, "_whippet/styles", indexSheet ?? ""), "utf8");
    expect(css).toStartWith(`${THEME}\nbody { margin: 0; }\n.card[data-w-`);
    expect(indexSheet).toBe(styleFileName(css));
    expect(readdirSync(join(dist, "_whippet/styles"))).toHaveLength(4); // three sheets and the manifest

    // The production server links the extracted stylesheet and serves it with a long cache. (The pages of `dist/`
    // are not imported here: the test loader only compiles files inside the repository.)
    const production = createPageStyles({ root: dist, production: true, path: "/_whippet" });
    expect(await production.styles.head([], join(dist, "app", "pages", "index.whip"))).toBe(
      `<link rel="stylesheet" href="/_whippet/styles/${indexSheet ?? ""}">`,
    );
    // Without Tailwind no sheet is shared, so a page the build did not see inlines its components' styles.
    expect(manifest?.shared).toEqual([]);
    expect(await production.styles.head([Card], null)).toStartWith("<style>.card[");
    const serve = async (path: string, method = "GET") =>
      production.serve(new Request(`http://localhost${path}`, { method }));
    const sheet = await serve(`/_whippet/styles/${indexSheet ?? ""}`);
    expect(sheet?.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(sheet?.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await sheet?.text()).toBe(css);
    expect(await (await serve(`/_whippet/styles/${indexSheet ?? ""}`, "HEAD"))?.text()).toBe("");
    const server = new Elysia().use(
      whippet({ secret: SECRET, context: emptyContext, identity: () => "guest", production: true, root: dist }),
    );
    expect((await get(server, `/_whippet/styles/${indexSheet ?? ""}`)).body).toBe(css);
    expect(await serve("/_whippet/styles/0000.css")).toBeNull();
    expect(await serve("/_whippet/styles/../x.css")).toBeNull();
  }, 60_000);

  test("a project without styles writes no stylesheet folder", async () => {
    const root = mkdtempSync(join(tmpdir(), "whippet-styles-"));
    roots.push(root);
    cpSync(join(import.meta.dir, "../router/fixtures/app/pages/about.whip"), join(root, "app/pages/about.whip"));
    expect(await runBuild({ root, log: () => undefined, error: () => undefined })).toBe(0);
    expect(existsSync(join(root, "dist/_whippet"))).toBe(false);
  }, 60_000);
});

describe("createPageStyles", () => {
  test("serves nothing outside production, for other methods or without a manifest", async () => {
    const dev = createPageStyles({ root: SITE, production: false, path: "/_whippet" });
    expect(await dev.serve(new Request("http://x/_whippet/styles/abc.css"))).toBeNull();
    const prod = createPageStyles({ root: SITE, production: true, path: "/_whippet" });
    expect(await prod.serve(new Request("http://x/_whippet/styles/abc.css"))).toBeNull();
    expect(await prod.serve(new Request("http://x/_whippet/styles/abc.css", { method: "POST" }))).toBeNull();
    expect(await prod.serve(new Request("http://x/other"))).toBeNull();
  });

  test("a built app links the shared sheet for a page the build did not see, and never compiles Tailwind", async () => {
    // An accounts page of a Tailwind app (decision 0878): dist/ has no Tailwind input, so compiling failed with 500.
    const dist = mkdtempSync(join(tmpdir(), "whippet-styles-shared-"));
    roots.push(dist);
    mkdirSync(join(dist, "_whippet/styles"), { recursive: true });
    writeFileSync(
      join(dist, "_whippet/styles/manifest.json"),
      JSON.stringify({ pages: { "app/pages/index.whip": ["aa11.css", "bb22.css"] }, shared: ["aa11.css", "x/../y"] }),
    );
    expect(await readManifest(dist)).toEqual({ pages: { "app/pages/index.whip": ["aa11.css", "bb22.css"] } });
    writeFileSync(
      join(dist, "_whippet/styles/manifest.json"),
      JSON.stringify({ pages: { "app/pages/index.whip": ["aa11.css", "bb22.css"] }, shared: ["aa11.css"] }),
    );
    const built = createPageStyles({ root: dist, production: true, path: "/_whippet", tailwind: true });
    expect(await built.styles.head([Card], null)).toStartWith(
      '<link rel="stylesheet" href="/_whippet/styles/aa11.css"><style>.card[',
    );
    expect(await built.styles.head([], null)).toBe('<link rel="stylesheet" href="/_whippet/styles/aa11.css">');
  });

  test("pageKey and readManifest", async () => {
    expect(pageKey(join(SITE, "app", "pages", "index.whip"), SITE)).toBe("app/pages/index.whip");
    expect(await readManifest(SITE)).toBeNull();
  });
});
