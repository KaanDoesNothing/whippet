/**
 * The Vite app example over HTTP (decision 0475): the development server renders through Vite's SSR module runner
 * and shows compile errors in Vite's overlay; `vite build` writes the client files and the server bundle, and the
 * production server serves the same page from them.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";
import { start, type Started } from "../server";

setDefaultTimeout(60_000);

const root = join(import.meta.dir, "..");
const home = join(root, "src", "pages", "Home.whip");

describe("development", () => {
  let server: Started;
  beforeAll(async () => {
    server = await start({ production: false, port: 0 });
  });
  afterAll(() => server.stop());

  test("renders the page with Whippet's styles and Vite's client", async () => {
    const response = await fetch(`${server.url}/`);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('<h1 id="title">Hello, Vite!</h1>');
    expect(html).toContain("<strong>Markdown</strong>");
    expect(html).toContain('data-w-client="src/components/Counter"');
    expect(html).toContain("<style>");
    expect(html).toContain("/@vite/client");
  });

  test("answers an unknown path with the not-found page", async () => {
    const response = await fetch(`${server.url}/nowhere`);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("Not found");
  });

  test("serves the client modules through Vite", async () => {
    const response = await fetch(`${server.url}/@id/virtual:whippet/client`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("register");
  });

  test("shows a template that does not compile in the error overlay", async () => {
    const before = await readFile(home, "utf8");
    try {
      await writeFile(home, `${before}\np {broken\n`);
      // The watcher drops the module; poll until the next render sees the broken file.
      let html = "";
      for (let i = 0; i < 50 && !html.includes("ErrorOverlay"); i++) {
        await Bun.sleep(100);
        html = await (await fetch(`${server.url}/`)).text();
      }
      expect(html).toContain("ErrorOverlay");
      expect(html).toContain("WHIP1004");
    } finally {
      await writeFile(home, before);
    }
  });
});

describe("production", () => {
  let server: Started;
  beforeAll(async () => {
    await rm(join(root, "dist"), { recursive: true, force: true });
    await build({ root, logLevel: "silent", build: { outDir: "dist/client" } });
    await build({ root, logLevel: "silent", build: { outDir: "dist/server", ssr: "src/entry-server.ts" } });
    server = await start({ production: true, port: 0 });
  });
  afterAll(() => server.stop());

  test("renders the page with the built script and stylesheet", async () => {
    const html = await (await fetch(`${server.url}/`)).text();
    expect(html).toContain('<h1 id="title">Hello, Vite!</h1>');
    expect(html).not.toContain("/@vite/client");
    const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
    expect(script).toBeDefined();
    const response = await fetch(`${server.url}${script ?? ""}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("immutable");
  });

  test("the server bundle imports Whippet at runtime instead of bundling it", async () => {
    const bundle = await readFile(join(root, "dist", "server", "entry-server.js"), "utf8");
    expect(bundle).toContain('from "whippet-lang/runtime"');
    expect(bundle).not.toContain("function escape(");
  });

  test("serves only built assets", async () => {
    expect((await fetch(`${server.url}/assets/..%2F..%2Fserver.ts`)).status).toBe(404);
  });
});
