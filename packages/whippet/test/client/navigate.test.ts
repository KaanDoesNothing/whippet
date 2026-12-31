/**
 * Navigation's pure parts (decisions 0011, 0310 to 0319): which links and forms it takes over, the head merge,
 * the caches, the settings tag and the server side. The DOM parts run in Chromium (`examples/navigation`).
 */
import { describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pageCache } from "../../src/client/navigate/cache";
import {
  formTarget,
  linkTarget,
  looksLikePage,
  prefetchTarget,
  sameOriginPage,
  samePage,
  type ClickFacts,
  type FormFacts,
  type LinkFacts,
} from "../../src/client/navigate/eligible";
import { NAVIGATE_HEADER, classify, fetchPage } from "../../src/client/navigate/fetch";
import { describeItem, planHead, type ElementFacts } from "../../src/client/navigate/head";
import { completeChunks, hashId } from "../../src/client/navigate/late";
import {
  NAVIGATION_CHUNKS_FILE,
  NAVIGATION_FILE,
  bundleNavigation,
  bundleNavigationFiles,
  configUsesNavigation,
  createNavigationAsset,
  navigationConfig,
  type NavigationOption,
} from "../../src/client/navigate/server";
import { parseSettings, settingsTag } from "../../src/client/navigate/settings";
import { renderWithHead } from "../../src/server/head";

const here = "https://a.test/docs/intro?x=1";
const link = (href: string | null, more: Partial<LinkFacts> = {}): LinkFacts => ({
  href,
  target: null,
  download: false,
  reload: false,
  ...more,
});
const click = (more: Partial<ClickFacts> = {}): ClickFacts => ({
  button: 0,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  defaultPrevented: false,
  ...more,
});
const form = (more: Partial<FormFacts> = {}): FormFacts => ({
  method: "get",
  action: "/search",
  target: null,
  reload: false,
  ...more,
});

describe("links", () => {
  test("a plain click on a same-origin page link navigates in place", () => {
    expect(linkTarget(link("/about"), click(), here)?.href).toBe("https://a.test/about");
    expect(linkTarget(link("guide"), click(), here)?.href).toBe("https://a.test/docs/guide");
    expect(linkTarget(link("/about#team"), click(), here)?.href).toBe("https://a.test/about#team");
    expect(linkTarget(link("/page.html"), click(), here)?.href).toBe("https://a.test/page.html");
  });

  test("modifier keys, other buttons and handled clicks are left to the browser", () => {
    for (const facts of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
      { defaultPrevented: true },
    ]) {
      expect(linkTarget(link("/about"), click(facts), here)).toBeNull();
    }
  });

  test("target, download, data-reload, other origins, other schemes and files load fully", () => {
    expect(linkTarget(link("/about", { target: "_blank" }), click(), here)).toBeNull();
    expect(linkTarget(link("/about", { target: "_self" }), click(), here)).not.toBeNull();
    expect(linkTarget(link("/about", { target: "" }), click(), here)).not.toBeNull();
    expect(linkTarget(link("/about", { download: true }), click(), here)).toBeNull();
    expect(linkTarget(link("/about", { reload: true }), click(), here)).toBeNull();
    expect(linkTarget(link("https://b.test/"), click(), here)).toBeNull();
    expect(linkTarget(link("http://a.test/about"), click(), here)).toBeNull();
    expect(linkTarget(link("mailto:x@a.test"), click(), here)).toBeNull();
    expect(linkTarget(link("javascript:void 0"), click(), here)).toBeNull();
    expect(linkTarget(link("/files/report.pdf"), click(), here)).toBeNull();
    expect(linkTarget(link(null), click(), here)).toBeNull();
    expect(linkTarget(link("http://[::1"), click(), here)).toBeNull();
  });

  test("hash links on the page on screen scroll as usual", () => {
    expect(linkTarget(link("#part"), click(), here)).toBeNull();
    expect(linkTarget(link("/docs/intro?x=1#part"), click(), here)).toBeNull();
    // Another query is another page.
    expect(linkTarget(link("/docs/intro?x=2#part"), click(), here)).not.toBeNull();
    // The same page without a hash reloads it in place.
    expect(linkTarget(link("/docs/intro?x=1"), click(), here)).not.toBeNull();
  });

  test("prefetch follows the same rules, without the click", () => {
    expect(prefetchTarget(link("/about"), here)?.href).toBe("https://a.test/about");
    expect(prefetchTarget(link("/about", { reload: true }), here)).toBeNull();
    expect(prefetchTarget(link("/x.zip"), here)).toBeNull();
  });

  test("page-looking paths and same-page comparison", () => {
    expect(looksLikePage(new URL("https://a.test/"))).toBe(true);
    expect(looksLikePage(new URL("https://a.test/v1.2/guide"))).toBe(true);
    expect(looksLikePage(new URL("https://a.test/index.PHP"))).toBe(true);
    expect(looksLikePage(new URL("https://a.test/feed.xml"))).toBe(false);
    expect(samePage(new URL("https://a.test/a?b#c"), new URL("https://a.test/a?b"))).toBe(true);
    expect(samePage(new URL("https://a.test/a?b"), new URL("https://a.test/a?c"))).toBe(false);
    expect(sameOriginPage("//b.test/x", here)).toBeNull();
  });
});

describe("forms", () => {
  test("a GET form navigates to its action with the fields as the query", () => {
    const entries: [string, string][] = [
      ["q", "cats & dogs"],
      ["page", "2"],
    ];
    expect(formTarget(form(), entries, here)?.href).toBe("https://a.test/search?q=cats+%26+dogs&page=2");
    // The fields replace the action's own query, as the browser does.
    expect(formTarget(form({ action: "/search?old=1#x" }), [["q", "a"]], here)?.href).toBe("https://a.test/search?q=a");
  });

  test("an empty action submits to the current page", () => {
    expect(formTarget(form({ action: null }), [["q", "a"]], here)?.href).toBe("https://a.test/docs/intro?q=a");
    expect(formTarget(form({ action: "" }), [], here)?.href).toBe("https://a.test/docs/intro");
  });

  test("POST, dialog, data-reload, target, other origins and files are left to the browser", () => {
    expect(formTarget(form({ method: "post" }), [], here)).toBeNull();
    expect(formTarget(form({ method: "dialog" }), [], here)).toBeNull();
    expect(formTarget(form({ reload: true }), [], here)).toBeNull();
    expect(formTarget(form({ target: "_blank" }), [], here)).toBeNull();
    expect(formTarget(form({ action: "https://b.test/search" }), [], here)).toBeNull();
    expect(formTarget(form(), [["upload", { name: "a.txt" }]], here)).toBeNull();
  });
});

const facts = (more: Partial<ElementFacts>): ElementFacts => ({
  tag: "meta",
  rel: null,
  href: null,
  src: null,
  html: "",
  text: "",
  ...more,
});

describe("head", () => {
  test("elements are keyed by what makes them the same", () => {
    expect(describeItem(facts({ tag: "title", text: "A" }))).toEqual({ kind: "title", key: "title" });
    expect(describeItem(facts({ tag: "style", text: "a{}" }))).toEqual({ kind: "style", key: "style:a{}" });
    expect(describeItem(facts({ tag: "link", rel: "Preload Stylesheet", href: "https://a.test/a.css" }))).toEqual({
      kind: "style",
      key: "link:https://a.test/a.css",
    });
    expect(describeItem(facts({ tag: "link", rel: "canonical", html: '<link rel="canonical">' }))).toEqual({
      kind: "other",
      key: '<link rel="canonical">',
    });
    expect(describeItem(facts({ tag: "script", src: "https://a.test/r.js" }))).toEqual({
      kind: "script",
      key: "script:https://a.test/r.js",
    });
    expect(describeItem(facts({ tag: "script", src: "", text: "x()" }))).toEqual({ kind: "script", key: "inline:x()" });
    expect(describeItem(facts({ tag: "meta", html: '<meta name="description" content="a">' })).kind).toBe("other");
  });

  test("new styles go in before the swap, old ones out after; scripts are added, never removed", () => {
    const current = [
      { kind: "title", key: "title" },
      { kind: "style", key: "link:/shared.css" },
      { kind: "style", key: "link:/a.css" },
      { kind: "script", key: "script:/runtime.js" },
      { kind: "other", key: '<meta name="description" content="A">' },
      { kind: "other", key: '<meta charset="utf-8">' },
    ] as const;
    const next = [
      { kind: "other", key: '<meta charset="utf-8">' },
      { kind: "title", key: "title" },
      { kind: "style", key: "link:/shared.css" },
      { kind: "style", key: "link:/b.css" },
      { kind: "style", key: "style:.b{}" },
      { kind: "script", key: "script:/island-b.js" },
      { kind: "other", key: '<meta name="description" content="B">' },
    ] as const;
    expect(planHead(current, next)).toEqual({
      addBeforeSwap: [3, 4],
      addAfterSwap: [5, 6],
      removeAfterSwap: [2, 4],
    });
  });

  test("a duplicate in the next head is added once", () => {
    const item = { kind: "style", key: "link:/b.css" } as const;
    expect(planHead([], [item, item]).addBeforeSwap).toEqual([0]);
  });
});

describe("pageCache", () => {
  test("keeps at most `size` entries, oldest out first, each for `maxAge`", () => {
    let now = 0;
    const cache = pageCache<string>(2, 100, () => now);
    cache.set("a", "A");
    cache.set("b", "B");
    cache.set("a", "A2");
    cache.set("c", "C");
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe("A2");
    now = 101;
    expect(cache.get("c")).toBeUndefined();
    cache.set("d", "D");
    expect(cache.take("d")).toBe("D");
    expect(cache.take("d")).toBeUndefined();
    // Exactly `maxAge` old is still fresh.
    cache.set("e", "E");
    now = 201;
    expect(cache.get("e")).toBe("E");
    now = 202;
    expect(cache.take("e")).toBeUndefined();
  });

  test("after a size's worth of new entries the oldest ones are gone", () => {
    const cache = pageCache<number>(3, 100, () => 0);
    for (let i = 0; i < 10; i += 1) cache.set(String(i), i);
    expect(["6", "7", "8", "9"].map((key) => cache.get(key))).toEqual([undefined, 7, 8, 9]);
  });

  test("a size of 0 keeps nothing", () => {
    const cache = pageCache<string>(0, 100, () => 0);
    cache.set("a", "A");
    expect(cache.get("a")).toBeUndefined();
  });
});

describe("responses", () => {
  const origin = "https://a.test";
  test("HTML from the same origin is swapped in, whatever the status", () => {
    expect(classify(200, "text/html; charset=utf-8", "https://a.test/x", origin)).toBe("page");
    expect(classify(404, "text/html", "https://a.test/x", origin)).toBe("page");
    expect(classify(500, "TEXT/HTML", "https://a.test/x", origin)).toBe("page");
  });

  test("409, empty answers, other types and other origins load fully", () => {
    expect(classify(409, "text/html", "https://a.test/x", origin)).toBe("reload");
    expect(classify(204, "text/html", "https://a.test/x", origin)).toBe("reload");
    expect(classify(200, "application/json", "https://a.test/x", origin)).toBe("reload");
    expect(classify(200, null, "https://a.test/x", origin)).toBe("reload");
    expect(classify(200, "text/html", "https://b.test/x", origin)).toBe("reload");
    expect(classify(200, "text/html", "not a url", origin)).toBe("reload");
  });
});

describe("settings", () => {
  const settings = { build: 'b<1>&"', prefetch: "hover", progress: true, cache: 10 } as const;

  test("the tag round-trips through the attribute", () => {
    const tag = settingsTag(settings);
    expect(tag).not.toContain('"b<');
    const content = /content="([^"]*)"/.exec(tag)?.[1] ?? "";
    const decoded = content
      .replaceAll("&quot;", '"')
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&");
    expect(parseSettings(decoded)).toEqual(settings);
  });

  test("anything malformed reads as no settings", () => {
    for (const content of [
      null,
      undefined,
      "",
      "{",
      "null",
      "[]",
      '{"build":"","prefetch":"hover","progress":true,"cache":1}',
      '{"build":"b","prefetch":"always","progress":true,"cache":1}',
      '{"build":"b","prefetch":false,"progress":"yes","cache":1}',
      '{"build":"b","prefetch":false,"progress":true,"cache":1.5}',
      '{"build":"b","prefetch":false,"progress":true,"cache":51}',
    ]) {
      expect(parseSettings(content)).toBeNull();
    }
    expect(parseSettings('{"build":"b","prefetch":false,"progress":false,"cache":0}')).not.toBeNull();
  });
});

describe("navigationConfig", () => {
  test("off by default, defaults for true, values checked", () => {
    expect(navigationConfig(undefined)).toBeNull();
    expect(navigationConfig(false)).toBeNull();
    expect(navigationConfig(true)).toEqual({ prefetch: "hover", progress: true, cache: 10 });
    expect(navigationConfig({ prefetch: false, cache: 0 })).toEqual({ prefetch: false, progress: true, cache: 0 });
    // A plain JavaScript config is not type checked, so the values are.
    const bad = (value: unknown) => () => navigationConfig(value as NavigationOption);
    expect(bad({ prefetch: "always" })).toThrow(/prefetch/);
    expect(bad({ progress: "yes" })).toThrow(/progress/);
    expect(bad({ cache: -1 })).toThrow(/cache/);
    expect(bad({ cache: 2.5 })).toThrow(/cache/);
  });
});

describe("the navigation asset", () => {
  const config = { prefetch: "hover", progress: true, cache: 10 } as const;

  test("bundles without the live runtime and serves the script by hash", async () => {
    const root = await mkdtemp(join(tmpdir(), "whippet-nav-"));
    let build = "b1";
    const asset = createNavigationAsset({ root, production: false, path: "/_w", config, buildId: () => build });
    const head = await asset.head();
    expect(head).toContain('<meta name="whippet-navigation" content="{&quot;build&quot;:&quot;b1&quot;');
    const src = /src="([^"]+)"/.exec(head)?.[1] ?? "";
    expect(src).toMatch(/^\/_w\/navigate\/[a-f0-9]{16}\.js$/);
    const response = await asset.serve(new Request(`https://a.test${src}`));
    expect(response?.headers.get("cache-control")).toContain("immutable");
    const code = (await response?.text()) ?? "";
    expect(code).toContain("whippet:navigated");
    // No reactivity and no morph: pages without live components stay light. `data-w-key` is a string only the
    // morph uses, so it survives minifying.
    expect(code).not.toContain("morph");
    expect(code).not.toContain("data-w-key");
    expect(await asset.serve(new Request(`https://a.test${src}`, { method: "HEAD" })).then((r) => r?.status)).toBe(200);
    expect(await asset.serve(new Request(`https://a.test${src}`, { method: "POST" }))).toBeNull();
    expect(await asset.serve(new Request("https://a.test/_w/navigate/0000000000000000.js"))).toBeNull();
    expect(await asset.serve(new Request("https://a.test/other"))).toBeNull();
    // The build id is read per page.
    build = "b2";
    expect(await asset.head()).toContain("b2");
  });

  test("keeps code most pages never run in chunks, served next to the script and preloaded when needed", async () => {
    const root = await mkdtemp(join(tmpdir(), "whippet-nav-"));
    const { code, chunks } = await bundleNavigationFiles();
    expect(chunks.map((chunk) => chunk.name).sort()).toEqual([
      "colorMode",
      "fields",
      "late",
      "progress",
      "spa",
      "transition",
    ]);
    for (const chunk of chunks) {
      expect(chunk.file).toMatch(/^[0-9a-f]{16}\.js$/);
      expect(code).toContain(`import("./${chunk.file}")`);
    }
    // The shell table's parser, the naming of transition elements and the bar live in their chunks only.
    expect(code).not.toContain("data-w-cap");
    expect(code).not.toContain("view-transition-name");
    expect(code).not.toContain("--whippet-progress-color");
    expect(chunks.find((chunk) => chunk.name === "spa")?.code).toContain("data-w-cap");

    const plain = createNavigationAsset({ root, production: false, path: "/_w", config, buildId: () => "b" });
    expect(await plain.head("<main><h1>Hi</h1></main>")).not.toContain("modulepreload");
    // A streamed page preloads the late chunk; a page with a field the one that copies its value (0803, 0804).
    const href = (name: string) =>
      `<link rel="modulepreload" href="/_w/navigate/${chunks.find((chunk) => chunk.name === name)?.file ?? ""}">`;
    const streamed = await plain.head("<main><!--w:d:1--><p>Loading</p><!--/w:d:1--></main>");
    expect(streamed).toContain(href("late"));
    expect(streamed).not.toContain(href("fields"));
    for (const field of ['<input name="q">', "<textarea></textarea>", "<select></select>"]) {
      expect(await plain.head(`<form>${field}</form>`)).toContain(href("fields"));
    }
    expect(await plain.head("<p>&lt;input&gt; and &lt;!--w:d:1--&gt;</p>")).not.toContain("modulepreload");
    expect(await plain.head("<inputs></inputs>")).not.toContain("modulepreload");
    const named = await plain.head('<img data-transition-name="hero">');
    const transition = chunks.find((chunk) => chunk.name === "transition");
    expect(named).toContain(`<link rel="modulepreload" href="/_w/navigate/${transition?.file ?? ""}">`);
    // Escaped text cannot ask for a chunk.
    expect(await plain.head("data-transition-name=&quot;hero&quot;")).not.toContain("modulepreload");
    const served = await plain.serve(new Request(`https://a.test/_w/navigate/${transition?.file ?? ""}`));
    expect(served?.headers.get("cache-control")).toContain("immutable");
    expect(await served?.text()).toContain("view-transition-name");

    const configured = createNavigationAsset({
      root,
      production: false,
      path: "/_w",
      config,
      buildId: () => "b",
      preload: ["colorMode", "spa"],
    });
    expect((await configured.head()).match(/modulepreload/g)?.length).toBe(2);
  });

  test("a production server serves the chunks `whippet build` wrote", async () => {
    const root = await mkdtemp(join(tmpdir(), "whippet-nav-"));
    await mkdir(join(root, "_whippet"), { recursive: true });
    await writeFile(join(root, NAVIGATION_FILE), "import('./0123456789abcdef.js');");
    const chunk = { name: "spa", file: "0123456789abcdef.js", code: "export const spa = 1;" };
    await writeFile(join(root, NAVIGATION_CHUNKS_FILE), JSON.stringify([chunk]));
    const asset = createNavigationAsset({
      root,
      production: true,
      path: "/_w",
      config,
      buildId: () => "b",
      preload: ["spa"],
    });
    expect(await asset.head()).toContain('<link rel="modulepreload" href="/_w/navigate/0123456789abcdef.js">');
    const served = await asset.serve(new Request("https://a.test/_w/navigate/0123456789abcdef.js"));
    expect(await served?.text()).toBe(chunk.code);
  });

  test("a production build's file is served when it exists", async () => {
    const root = await mkdtemp(join(tmpdir(), "whippet-nav-"));
    await mkdir(join(root, "_whippet"), { recursive: true });
    await writeFile(join(root, NAVIGATION_FILE), "console.log('built');");
    const asset = createNavigationAsset({ root, production: true, path: "/_w", config, buildId: () => "b" });
    const src = /src="([^"]+)"/.exec(await asset.head())?.[1] ?? "";
    expect(await (await asset.serve(new Request(`https://a.test${src}`)))?.text()).toBe("console.log('built');");
  });

  test("is small", async () => {
    // Tracked precisely by the benchmark; this only catches the live runtime being pulled in by accident.
    expect(Bun.gzipSync(await bundleNavigation()).length).toBeLessThan(8000);
  });

  test("@whippetHead writes it on every page, before the runtime", async () => {
    const html = await renderWithHead(
      [],
      null,
      {
        head: () => Promise.resolve("<style></style>"),
        navigation: () => Promise.resolve("<nav-tags>"),
      },
      async () => {
        const { head } = await import("../../src/server/head");
        return `<head>${head()}</head>`;
      },
    );
    expect(html).toBe("<head><style></style><nav-tags></head>");
  });
});

describe("configUsesNavigation", () => {
  test("reads the option from the project's config", async () => {
    const make = async (files: Record<string, string>) => {
      const root = await mkdtemp(join(tmpdir(), "whippet-nav-config-"));
      for (const [name, text] of Object.entries(files)) await writeFile(join(root, name), text);
      return root;
    };
    expect(await configUsesNavigation(await make({}))).toBe(false);
    expect(
      await configUsesNavigation(await make({ "whippet.config.js": "export default { navigation: true };" })),
    ).toBe(true);
    expect(
      await configUsesNavigation(await make({ "whippet.config.ts": "export default { navigation: { cache: 0 } };" })),
    ).toBe(true);
    expect(
      await configUsesNavigation(await make({ "whippet.config.js": "export default { navigation: false };" })),
    ).toBe(false);
    expect(await configUsesNavigation(await make({ "whippet.config.js": "export const x = 1;" }))).toBe(false);
  });
});

describe("fetchPage", () => {
  test("pages, redirects, other answers, network errors and aborts", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const { pathname } = new URL(request.url);
        if (pathname === "/page") {
          return new Response(`<p>${request.headers.get(NAVIGATE_HEADER) ?? ""}</p>`, {
            status: 404,
            headers: { "content-type": "text/html" },
          });
        }
        if (pathname === "/old") return Response.redirect(new URL("/page", request.url), 302);
        if (pathname === "/slow") return Bun.sleep(2000).then(() => new Response("late"));
        return Response.json({});
      },
    });
    const base = `http://127.0.0.1:${String(server.port)}`;
    try {
      const signal = new AbortController().signal;
      expect(await fetchPage(`${base}/page`, signal)).toEqual({
        kind: "page",
        url: `${base}/page`,
        status: 404,
        html: "<p>1</p>",
        rest: null,
      });
      expect(await fetchPage(`${base}/old`, signal)).toMatchObject({ kind: "page", url: `${base}/page` });
      expect(await fetchPage(`${base}/data`, signal)).toEqual({ kind: "reload", url: `${base}/data` });
      const aborted = new AbortController();
      const slow = fetchPage(`${base}/slow`, aborted.signal);
      aborted.abort();
      await expect(slow).rejects.toThrow();
    } finally {
      await server.stop(true);
    }
    expect(await fetchPage(`${base}/page`, new AbortController().signal)).toEqual({
      kind: "reload",
      url: `${base}/page`,
    });
  });

  test("a streamed page resolves at the end of its shell, the comment split across pieces, the rest still open", async () => {
    let release: () => void = () => undefined;
    const late = new Promise<void>((resolve) => {
      release = resolve;
    });
    const server = Bun.serve({
      port: 0,
      fetch() {
        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(encoder.encode("<p>shell</p><!--w:"));
            await Bun.sleep(20);
            controller.enqueue(encoder.encode('s--><template data-w-chunk="1">'));
            await late;
            controller.enqueue(encoder.encode("late</template><!--w:c--></body>"));
            controller.close();
          },
        });
        return new Response(body, { headers: { "content-type": "text/html", "x-whippet-stream": "1" } });
      },
    });
    try {
      const outcome = await fetchPage(`http://127.0.0.1:${String(server.port)}/`, new AbortController().signal);
      if (outcome.kind !== "page" || outcome.rest === null) throw new Error("expected a streamed page");
      expect(outcome.html).toBe("<p>shell</p>");
      expect(outcome.rest.text).toBe('<template data-w-chunk="1">');
      release();
      let text = outcome.rest.text;
      for (;;) {
        const { done, value } = await outcome.rest.reader.read();
        if (done) break;
        text += outcome.rest.decoder.decode(value, { stream: true });
      }
      expect(completeChunks(text)).toEqual(['<template data-w-chunk="1">late</template><!--w:c-->', "</body>"]);
    } finally {
      await server.stop(true);
    }
  });
});

describe("completeChunks", () => {
  test("splits after the last complete chunk", () => {
    expect(completeChunks("")).toEqual(["", ""]);
    expect(completeChunks('<template data-w-chunk="1">a')).toEqual(["", '<template data-w-chunk="1">a']);
    expect(completeChunks("<template>a</template><!--w:c--><template>b</template><!--w:c--><temp")).toEqual([
      "<template>a</template><!--w:c--><template>b</template><!--w:c-->",
      "<temp",
    ]);
  });
});

describe("hashId", () => {
  test("decodes the id a hash names, as focusTarget does", () => {
    expect(hashId("")).toBe("");
    expect(hashId("#")).toBe("");
    expect(hashId("#end")).toBe("end");
    expect(hashId("#caf%C3%A9")).toBe("café");
    // A malformed escape is looked up as written.
    expect(hashId("#100%")).toBe("100%");
  });
});
