/**
 * The pure parts of client components (decisions 0009, 0270 and 0271): the markup they read, the store
 * description, and the pages' client bundles. The DOM parts run in Chromium (`examples/todo/test/client.e2e.ts`).
 */
import { describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CLIENT_DIR,
  bundleClient,
  clientSources,
  createClientAsset,
  extractClient,
  reachableIds,
  type ClientSources,
} from "../../src/client/bundle";
import { attributeValue, parseHandlers, parseIndexed, parseObject } from "../../src/client/markup";
import { store, storeInfo } from "../../src/client/store";
import type { StyleGraph } from "../../src/styles/loader";

describe("client markup", () => {
  test("data-w-on accepts compiled function entries next to action calls", () => {
    const json = JSON.stringify([
      { event: "click", modifiers: ["prevent"], fn: 2 },
      { event: "click", modifiers: [], fn: -1 },
      { event: "click", modifiers: [], fn: 1.5, action: "add" },
    ]);
    expect(parseHandlers(json)).toEqual([
      { event: "click", modifiers: ["prevent"], fn: 2 },
      { event: "click", modifiers: [], action: "add", args: [] },
    ]);
  });

  test("name:index lists split at the last colon and skip anything else", () => {
    expect(parseIndexed("href:2 md:hidden:3  xlink:href:0")).toEqual([
      ["href", 2],
      ["md:hidden", 3],
      ["xlink:href", 0],
    ]);
    expect(parseIndexed("nocolon :1 a:b a:-1")).toEqual([]);
    expect(parseIndexed(null)).toEqual([]);
  });

  test("JSON object attributes", () => {
    expect(parseObject('{"user.id":3}')).toEqual({ "user.id": 3 });
    expect(parseObject("[1]")).toBeNull();
    expect(parseObject("{broken")).toBeNull();
    expect(parseObject(null)).toBeNull();
  });

  test("attribute values follow the server's rules and its URL allow list", () => {
    expect(attributeValue("disabled", true)).toBe("");
    expect(attributeValue("disabled", false)).toBeNull();
    expect(attributeValue("aria-expanded", false)).toBe("false");
    expect(attributeValue("data-open", true)).toBe("true");
    expect(attributeValue("title", undefined)).toBeNull();
    expect(attributeValue("title", 3)).toBe("3");
    expect(attributeValue("href", "/users/1")).toBe("/users/1");
    expect(attributeValue("HREF", " javascript:alert(1)")).toBe("about:invalid#whippet-unsafe-url");
    expect(attributeValue("srcset", "a.png 1x, javascript:x 2x")).toBe("about:invalid#whippet-unsafe-url");
    expect(attributeValue("formaction", "data:text/html,x")).toBe("about:invalid#whippet-unsafe-url");
    for (const name of ["onclick", "OnLoad", "srcdoc", "style", "bad name"]) {
      expect(attributeValue(name, "x")).toBeUndefined();
    }
  });
});

describe("store()", () => {
  test("returns a frozen copy of the initial value with its description behind a symbol", () => {
    const initial = { items: [{ id: 1 }] };
    const cart = store("cart", initial, { persist: "local" });
    expect(cart.items).toEqual(initial.items);
    expect(cart).not.toBe(initial);
    expect(Object.keys(cart)).toEqual(["items"]);
    expect(JSON.stringify(cart)).toBe('{"items":[{"id":1}]}');
    expect(Object.isFrozen(cart.items[0])).toBe(true);
    expect(storeInfo(cart)).toEqual({ name: "cart", json: '{"items":[{"id":1}]}', persist: "local" });
    expect(storeInfo(store("theme", { dark: false }))?.persist).toBeNull();
  });

  test("refuses bad names and values that are not JSON objects", () => {
    expect(() => store("1cart", {})).toThrow(/must start with a letter/);
    expect(() => store("cart", [])).toThrow(/JSON object/);
    expect(() => store("cart", { when: new Date(0) })).toThrow(/JSON object/);
    expect(() => store("cart", { n: Number.NaN })).toThrow(/JSON object/);
  });

  test("storeInfo is null for anything else", () => {
    expect(storeInfo({ count: 0 })).toBeNull();
    expect(storeInfo(null)).toBeNull();
    expect(storeInfo({ [Symbol.for("whippet.store")]: { name: 1 } })).toBeNull();
  });
});

const dir = await mkdtemp(join(tmpdir(), "whippet-client-"));
await writeFile(join(dir, "count.ts"), "export const start = 41;\n");

describe("client bundles", () => {
  const sources: ClientSources = new Map([
    [
      "app/A",
      {
        id: "app/A",
        file: join(dir, "A.whip"),
        code: 'import { start } from "./count";\nexport default { fns: [(s: unknown) => start + 1] };\n',
      },
    ],
    ["app/B", { id: "app/B", file: join(dir, "B.whip"), code: "export default { fns: [] };\n" }],
  ]);

  test("reachableIds follows each component's imports once", () => {
    const b = { id: "app/B" };
    const a = { id: "app/A", styles: { css: null, uses: () => [b, a] } };
    const page = { id: "app/page", styles: { css: null, uses: () => [a, "not a component"] } };
    expect([...reachableIds([page, null])].sort()).toEqual(["app/A", "app/B", "app/page"]);
  });

  test("a bundle registers its modules and imports the runtime by URL", async () => {
    const code = await bundleClient([...sources.values()], "../runtime/0123456789abcdef.js");
    expect(code).toContain('from"../runtime/0123456789abcdef.js"');
    expect(code).toContain('"app/A"');
    expect(code).toContain("41");
    expect(code).not.toMatch(/\beval\(|new Function/);
  });

  test("from source, a page gets one script with the modules it reaches, served at its hash", async () => {
    const asset = createClientAsset({
      root: dir,
      production: false,
      path: "/_w",
      runtime: () => Promise.resolve("/_w/runtime/0123456789abcdef.js"),
      sources,
    });
    expect(await asset.script([{ id: "app/page" }])).toBe("");
    const tag = await asset.script([{ id: "app/A" }]);
    expect(tag).toMatch(/^<script type="module" src="\/_w\/client\/[0-9a-f]{16}\.js"><\/script>$/);
    expect(await asset.script([{ id: "app/A" }])).toBe(tag);
    const url = /src="([^"]+)"/.exec(tag)?.[1] ?? "";
    const response = await asset.serve(new Request(`http://localhost${url}`));
    expect(response?.headers.get("cache-control")).toContain("immutable");
    expect(await response?.text()).toContain("../runtime/0123456789abcdef.js");
    expect(await asset.serve(new Request("http://localhost/_w/client/0000000000000000.js"))).toBeNull();
    expect(await asset.serve(new Request("http://localhost/_w/client/x.js"))).toBeNull();
    expect(await asset.serve(new Request(`http://localhost${url}`, { method: "POST" }))).toBeNull();
    expect(await asset.serve(new Request("http://localhost/other"))).toBeNull();
  });

  test("whippet build writes each page's bundle and a manifest a production server reads", async () => {
    const root = await mkdtemp(join(tmpdir(), "whippet-client-build-"));
    await mkdir(join(root, "app/pages"), { recursive: true });
    const index = join(root, "app/pages/index.whip");
    const about = join(root, "app/pages/about.whip");
    await writeFile(index, "h1 Home\n");
    await writeFile(about, "h1 About\n");
    const graph: StyleGraph = new Map([
      [index, { css: null, uses: [join(dir, "A.whip")] }],
      [about, { css: null, uses: [] }],
    ]);
    const count = await extractClient({ root, outdir: root, graph, sources, config: {}, runtime: "runtime code" });
    expect(count).toBe(2);
    const manifest: unknown = JSON.parse(await readFile(join(root, CLIENT_DIR, "manifest.json"), "utf8"));
    expect(manifest).toMatchObject({ modules: ["app/A", "app/B"] });
    const asset = createClientAsset({
      root,
      production: true,
      path: "/_w",
      runtime: () => Promise.resolve(""),
      sources: new Map(),
    });
    const home = await asset.script([{ id: "app/pages/index", styles: { css: null, uses: () => [{ id: "app/A" }] } }]);
    const other = await asset.script([{ id: "app/B" }]);
    expect(home).not.toBe(other);
    expect(await asset.script([{ id: "app/pages/about" }])).toBe("");
    const url = /src="([^"]+)"/.exec(home)?.[1] ?? "";
    expect(await (await asset.serve(new Request(`http://localhost${url}`)))?.text()).toContain('"app/A"');
    expect(await extractClient({ root, outdir: root, graph, sources: new Map(), config: {}, runtime: "" })).toBe(0);
  });

  test("the loader's record is shared through globalThis", () => {
    expect(clientSources()).toBe(clientSources());
  });
});
