/**
 * Serving the browser runtime (decision 0191) and linking it from `@whippetHead` only on pages with a live
 * component (decision 0192), and its lazy chunks (decision 0612).
 */
import { describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  RUNTIME_CHUNKS_FILE,
  RUNTIME_CSS,
  RUNTIME_FILE,
  bundleRuntime,
  bundleRuntimeFiles,
  createRuntimeAsset,
  preloadLinks,
  readRuntimeChunks,
} from "../../src/client/asset";
import { renderWithHead, useLiveRuntime, head, type PageStyles } from "../../src/server/head";

const empty = await mkdtemp(join(tmpdir(), "whippet-runtime-"));

describe("the runtime bundle", () => {
  test("is one minified module that puts nothing on window", async () => {
    const code = await bundleRuntime();
    // Minified, about 28 kB before gzip since the runtime has its own signals and morph (decision 0360).
    expect(code.length).toBeGreaterThan(10_000);
    expect(code.length).toBeLessThan(40_000);
    // Nothing evaluates strings, so a policy without `unsafe-eval` holds (decision 0363).
    expect(/\beval\(|new Function\(/.test(code)).toBe(false);
    expect(/\bwindow\.\w+\s*=/.test(code)).toBe(false);
  });

  test("keeps the lazy chunks out of the core, which imports them by their hashed files", async () => {
    const { code, chunks } = await bundleRuntimeFiles();
    expect(chunks.map((chunk) => chunk.name).sort()).toEqual([
      "clock",
      "colorMode",
      "dialog",
      "notice",
      "upload",
      "view",
    ]);
    for (const chunk of chunks) {
      expect(chunk.file).toMatch(/^[0-9a-f]{16}\.js$/);
      expect(code).toContain(`import("./${chunk.file}")`);
      expect(/\beval\(|new Function\(/.test(chunk.code)).toBe(false);
    }
    // The chunks' own code is not in the core: the notice and the upload endpoint live in their chunks.
    expect(code).not.toContain("data-whippet-notice");
    expect(chunks.find((chunk) => chunk.name === "notice")?.code).toContain("data-whippet-notice");
    expect(code).not.toContain("/upload");
    expect(chunks.find((chunk) => chunk.name === "upload")?.code).toContain("/upload");
  });
});

describe("runtime chunks", () => {
  const chunks = [
    { name: "dialog", file: "0123456789abcdef.js", code: "d" },
    { name: "upload", file: "fedcba9876543210.js", code: "u" },
    { name: "notice", file: "00112233445566aa.js", code: "n" },
  ];

  test("a page's HTML preloads the chunks it uses at once, and no others", () => {
    expect(preloadLinks(chunks, '<dialog data-w-modal="">', "/_w/runtime/")).toBe(
      '<link rel="modulepreload" href="/_w/runtime/0123456789abcdef.js">',
    );
    expect(preloadLinks(chunks, '<input type="file" data-w-bind="value:a">', "/_w/runtime/")).toBe(
      '<link rel="modulepreload" href="/_w/runtime/fedcba9876543210.js">',
    );
    // Escaped text cannot hold the attribute; the notice has no marker.
    expect(preloadLinks(chunks, "type=&quot;file&quot; data-whippet-notice", "/_w/runtime/")).toBe("");
  });

  test("the runtime serves its chunks next to the core and preloads them from @whippetHead", async () => {
    const runtime = createRuntimeAsset({ root: empty, production: false, path: "/_w" });
    const tag = await runtime.script('<dialog data-w-modal="">');
    const href = /rel="modulepreload" href="([^"]+)"/.exec(tag)?.[1] ?? "";
    expect(href).toMatch(/^\/_w\/runtime\/[0-9a-f]{16}\.js$/);
    const response = await runtime.serve(new Request(`http://localhost${href}`));
    expect(response?.headers.get("cache-control")).toContain("immutable");
    // The Tab wrapping of the dialog chunk.
    expect(await response?.text()).toContain(":modal");
  });

  test("a production server serves the chunks `whippet build` wrote", async () => {
    const root = await mkdtemp(join(tmpdir(), "whippet-chunks-"));
    await mkdir(join(root, "_whippet"), { recursive: true });
    await writeFile(join(root, RUNTIME_FILE), "console.log('built');");
    const written = [...chunks, { name: "bad", file: "../x.js", code: "" }];
    await writeFile(join(root, RUNTIME_CHUNKS_FILE), JSON.stringify(written));
    expect(await readRuntimeChunks(root)).toEqual(chunks);
    const runtime = createRuntimeAsset({ root, production: true, path: "/_w" });
    expect(await runtime.script('<dialog data-w-modal="">')).toContain("/_w/runtime/0123456789abcdef.js");
    const served = await runtime.serve(new Request("http://localhost/_w/runtime/fedcba9876543210.js"));
    expect(await served?.text()).toBe("u");
    expect(await runtime.serve(new Request("http://localhost/_w/runtime/1111111111111111.js"))).toBeNull();
  });

  test("a build without a list of chunks has none", async () => {
    expect(await readRuntimeChunks(empty)).toEqual([]);
    const root = await mkdtemp(join(tmpdir(), "whippet-chunks-"));
    await mkdir(join(root, "_whippet"), { recursive: true });
    await writeFile(join(root, RUNTIME_CHUNKS_FILE), '{"not":"a list"}');
    expect(await readRuntimeChunks(root)).toEqual([]);
  });
});

describe("createRuntimeAsset", () => {
  test("links and serves the bundle at a content-hashed URL under the plugin path", async () => {
    const runtime = createRuntimeAsset({ root: empty, production: false, path: "/_w" });
    const tag = await runtime.script();
    const url = /src="([^"]+)"/.exec(tag)?.[1] ?? "";
    expect(tag).toMatch(/^<script type="module" src="\/_w\/runtime\/[0-9a-f]{16}\.js"><\/script>$/);
    const response = await runtime.serve(new Request(`http://localhost${url}`));
    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(response?.headers.get("cache-control")).toContain("immutable");
    expect(await response?.text()).toBe(await bundleRuntime());
    const head = await runtime.serve(new Request(`http://localhost${url}`, { method: "HEAD" }));
    expect(await head?.text()).toBe("");
  });

  test("answers nothing for other paths, methods and stale hashes", async () => {
    const runtime = createRuntimeAsset({ root: empty, production: false, path: "/_w" });
    expect(await runtime.serve(new Request("http://localhost/other.js"))).toBeNull();
    expect(await runtime.serve(new Request("http://localhost/_w/runtime/0000000000000000.js"))).toBeNull();
    const url = /src="([^"]+)"/.exec(await runtime.script())?.[1] ?? "";
    expect(await runtime.serve(new Request(`http://localhost${url}`, { method: "POST" }))).toBeNull();
  });

  test("a production server uses the runtime `whippet build` wrote", async () => {
    const root = await mkdtemp(join(tmpdir(), "whippet-built-"));
    await mkdir(join(root, "_whippet"), { recursive: true });
    await writeFile(join(root, RUNTIME_FILE), "console.log('built');");
    const runtime = createRuntimeAsset({ root, production: true, path: "/_whippet" });
    const url = /src="([^"]+)"/.exec(await runtime.script())?.[1] ?? "";
    expect(await (await runtime.serve(new Request(`http://localhost${url}`)))?.text()).toBe("console.log('built');");
  });
});

describe("@whippetHead and live components", () => {
  const styles: PageStyles = {
    head: () => Promise.resolve("<style>s</style>"),
    live: () => Promise.resolve("<script>runtime</script>"),
  };

  test("a page with a live component gets the runtime after its styles", async () => {
    const html = await renderWithHead([], null, styles, () => {
      useLiveRuntime();
      return Promise.resolve(`<head>${head()}</head>`);
    });
    expect(html).toBe("<head><style>s</style><script>runtime</script></head>");
  });

  test("a page without one does not", async () => {
    const html = await renderWithHead([], null, styles, () => Promise.resolve(`<head>${head()}</head>`));
    expect(html).toBe("<head><style>s</style></head>");
  });

  test("outside a page renderer, marking does nothing", () => {
    expect(() => {
      useLiveRuntime();
    }).not.toThrow();
  });
});

describe("@whippetHead and client components (decision 0271)", () => {
  const styles: PageStyles = {
    head: () => Promise.resolve("<style>s</style>"),
    live: () => Promise.resolve("<script>runtime</script>"),
    client: (roots) => Promise.resolve(roots.length > 0 ? "<script>client</script>" : ""),
  };
  const page = (body: string) => () => Promise.resolve(`<head>${head()}</head>${body}`);

  test("a page that rendered a client root gets the runtime and its bundle", async () => {
    const html = await renderWithHead([{}], null, styles, page('<div data-w-client="a/B"></div>'));
    expect(html).toBe(
      '<head><style>s</style><script>runtime</script><script>client</script></head><div data-w-client="a/B"></div>',
    );
  });

  test("escaped text that mentions the attribute asks for nothing", async () => {
    const html = await renderWithHead([{}], null, styles, page("data-w-client=&quot;x&quot;"));
    expect(html).toBe("<head><style>s</style></head>data-w-client=&quot;x&quot;");
  });

  test("no client module reachable: no runtime unless a live component rendered", async () => {
    const html = await renderWithHead([], null, styles, page('<div data-w-client="a/B"></div>'));
    expect(html).toStartWith("<head><style>s</style></head>");
  });

  test("the runtime stylesheet is served at its content hash", async () => {
    const runtime = createRuntimeAsset({ root: empty, production: false, path: "/_w" });
    const href = /href="([^"]+)"/.exec(runtime.stylesheet())?.[1] ?? "";
    expect(href).toMatch(/^\/_w\/runtime\/[0-9a-f]{16}\.css$/);
    const response = await runtime.serve(new Request(`http://localhost${href}`));
    expect(response?.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(await response?.text()).toBe(RUNTIME_CSS);
    expect(RUNTIME_CSS).toContain("[data-whippet]");
    expect(await runtime.url()).toMatch(/^\/_w\/runtime\/[0-9a-f]{16}\.js$/);
  });
});
