// The Vite plugin in a real Vite dev server, in process (decisions 0470 to 0473): server rendering through the SSR
// module runner, client modules through the client environment, errors with code frames, and reloads.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer, isRunnableDevEnvironment, type ViteDevServer } from "vite";
import { whippetPlugin } from "../../src/vite";
import type { RenderResult } from "../../src/vite";

let root = "";
const BROKEN = "@props\n  name: string\n\np {name\n";
let server: ViteDevServer;

/** Loads the fixture's server entry through the SSR environment's module runner. */
async function renderPage(name: string): Promise<RenderResult> {
  const ssr = server.environments.ssr;
  if (!isRunnableDevEnvironment(ssr)) throw new Error("no runnable SSR environment");
  const entry: unknown = await ssr.runner.import("/entry.ts");
  const fn: unknown = typeof entry === "object" && entry !== null ? Reflect.get(entry, "renderPage") : undefined;
  if (typeof fn !== "function") throw new Error("entry.ts has no renderPage");
  // The fixture's `renderPage` returns `render()`'s result.
  return (await Reflect.apply(fn, undefined, [name])) as RenderResult;
}

beforeAll(async () => {
  // A copy, so tests can edit templates; inside the repository, so `whippet-lang` resolves from it.
  root = await mkdtemp(join(import.meta.dir, ".tmp-"));
  await cp(join(import.meta.dir, "fixtures", "app"), root, { recursive: true });
  // Written here, not kept as a fixture, so linting the repository never meets a template that does not compile.
  await writeFile(join(root, "Broken.whip"), BROKEN);
  server = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null },
    plugins: [whippetPlugin()],
  });
});

afterAll(async () => {
  await server.close();
  await rm(root, { recursive: true, force: true });
});

describe("server rendering through Vite", () => {
  test("renders templates, Markdown and component styles", async () => {
    const page = await renderPage("<Ada>");
    expect(page.html).toContain("Hello, &lt;Ada&gt;!");
    expect(page.html).toContain("<strong>Markdown</strong>");
    expect(page.html).toContain('data-w-client="components/Counter"');
    // The imported stylesheet comes before the component's own rules (decision 0152).
    expect(page.css.indexOf("font-weight: bold")).toBeGreaterThanOrEqual(0);
    expect(page.css.indexOf("font-weight: bold")).toBeLessThan(page.css.indexOf("display: flex"));
    expect(page.head.startsWith("<style>")).toBe(true);
  });

  test("picks up an edited template on the next render", async () => {
    const file = join(root, "Page.whip");
    const before = await readFile(file, "utf8");
    await writeFile(file, before.replace("h1 Hello", "h1 Goodbye"));
    const ssr = server.environments.ssr;
    const modules = ssr.moduleGraph.getModulesByFile(file.replaceAll("\\", "/"));
    for (const node of modules ?? []) ssr.moduleGraph.invalidateModule(node);
    if (isRunnableDevEnvironment(ssr)) ssr.runner.clearCache();
    expect((await renderPage("Ada")).html).toContain("Goodbye, Ada!");
    await writeFile(file, before);
  });
});

describe("client code through Vite", () => {
  test("serves a template's client module as JavaScript", async () => {
    const result = await server.environments.client.transformRequest("/components/Counter.whip?whippet-client");
    expect(result?.code).toContain("export default");
    expect(result?.code).not.toContain(": string");
  });

  test("a template without client code exports null", async () => {
    const result = await server.environments.client.transformRequest("/Page.whip?whippet-client");
    expect(result?.code).toContain("export default null");
  });

  test("virtual:whippet/client registers every template's client module", async () => {
    const result = await server.environments.client.transformRequest("virtual:whippet/client");
    const code = result?.code ?? "";
    expect(code).toContain("register");
    expect(code).toMatch(/Counter\.whip\?(?:import&)?whippet-client/);
  });
});

describe("compile errors", () => {
  test("carry the code frame and position for Vite's overlay", async () => {
    let caught: unknown = null;
    try {
      await server.environments.client.transformRequest("/Broken.whip?whippet-client");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    const error = caught as Error & { frame?: string; loc?: { line: number }; plugin?: string };
    expect(error.message).toContain("Cannot compile Broken.whip");
    expect(error.plugin).toBe("whippet");
    expect(error.frame).toContain("Broken.whip:4:");
    expect(error.loc?.line).toBe(4);
  });
});
