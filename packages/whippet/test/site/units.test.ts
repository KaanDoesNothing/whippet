/**
 * The pieces of the Markdown integration on their own: config settings, the `.md` loader, `content()`,
 * the layouts' `page` prop, `.md` routes, and the prerender helpers (decisions 0160 to 0165).
 */
import { afterAll, describe, expect, test } from "bun:test";
import { t } from "elysia";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { whippetPlugin } from "../../src/bun";
import { buildPrerenderMode, prerenderBuilt, prerenderMode } from "../../src/cli/prerender";
import { configureContent, content, contentDir } from "../../src/content";
import { pageExports, pageInfo } from "../../src/router/page-info";
import { scanPages } from "../../src/router/scan";
import { isExcluded, linkTarget, planPrerender, prerender } from "../../src/prerender/run";
import { prerenderedFiles, prerenderedPath } from "../../src/prerender/serve";
import { allowHtmlFor, collectionOf, readSettings, settingsOf, type ProjectSettings } from "../../src/settings";
import { removeProject, tempProject, writeFiles } from "../cli/helpers";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) removeProject(root);
});
const project = (files: Record<string, string>): string => {
  const root = tempProject(files);
  roots.push(root);
  return root;
};

/** A project inside this folder, for files this process imports through the preloaded loader. */
const inside = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(import.meta.dir, ".units-"));
  roots.push(root);
  writeFiles(root, files);
  return root;
};

describe("settings", () => {
  test("picks markdown, content and prerender out of a config and checks their shape", () => {
    const highlight = (code: string): string => code;
    expect(settingsOf({ secret: "x", markdown: { highlight }, prerender: true })).toEqual({
      markdown: { highlight },
      content: {},
      prerender: true,
    });
    expect(settingsOf(null)).toEqual({ markdown: {}, content: {}, prerender: undefined });
    expect(() => settingsOf({ markdown: "yes" })).toThrow("`markdown` must be an object");
    expect(() => settingsOf({ markdown: { highlight: 1 } })).toThrow("`markdown.highlight` must be a function");
    expect(() => settingsOf({ prerender: "all" })).toThrow("`prerender` must be true, false or an object");
  });

  test("reads the config file when there is one", async () => {
    expect(await readSettings(project({ "x.txt": "" }))).toEqual({ markdown: {}, content: {}, prerender: undefined });
    const root = project({ "whippet.config.ts": "export default { markdown: { allowHtml: true } };\n" });
    expect((await readSettings(root)).markdown).toEqual({ allowHtml: true });
  });

  test("a file's collection and its raw HTML policy", () => {
    const root = join(tmpdir(), "site");
    const settings: ProjectSettings = {
      markdown: { allowHtml: false },
      content: { dir: "content", collections: { docs: { allowHtml: true } } },
      prerender: undefined,
    };
    expect(collectionOf(join(root, "content", "docs", "a.md"), root, settings.content)?.name).toBe("docs");
    expect(collectionOf(join(root, "content", "a.md"), root, settings.content)).toBeNull();
    expect(collectionOf(join(root, "app", "pages", "a.md"), root, settings.content)).toBeNull();
    expect(allowHtmlFor(join(root, "content", "docs", "a.md"), root, settings)).toBe(true);
    expect(allowHtmlFor(join(root, "content", "blog", "a.md"), root, settings)).toBe(false);
    expect(allowHtmlFor(join(root, "a.md"), root, { ...settings, markdown: {} })).toBe(false);
  });
});

describe("the .md loader", () => {
  async function build(files: Record<string, string>, settings?: ProjectSettings) {
    const dir = await mkdtemp(join(tmpdir(), "whippet-build-"));
    try {
      for (const [name, text] of Object.entries(files)) {
        mkdirSync(join(dir, name, ".."), { recursive: true });
        await writeFile(join(dir, name), text);
      }
      return await Bun.build({
        entrypoints: [join(dir, "entry.ts")],
        target: "bun",
        plugins: [
          whippetPlugin(
            settings === undefined ? { root: dir } : { root: dir, settings: () => Promise.resolve(settings) },
          ),
        ],
        throw: false,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  test("compiles .md imports, with raw HTML allowed only where the settings say", async () => {
    const files = {
      "entry.ts": 'export * from "./content/docs/a.md";\nexport { default } from "./content/docs/a.md";\n',
      "content/docs/a.md": "---\ntitle: A\n---\n<kbd>x</kbd>\n\n```ts\nlet a\n```\n",
    };
    const plain = await build(files);
    expect(plain.success).toBe(true);
    const plainText = (await plain.outputs[0]?.text()) ?? "";
    expect(plainText).toContain("&lt;kbd&gt;");
    const settings: ProjectSettings = {
      markdown: { highlight: (_code, lang) => `<b>${lang}</b>` },
      content: { dir: "content", collections: { docs: { allowHtml: true } } },
      prerender: undefined,
    };
    const allowed = await build(files, settings);
    const text = (await allowed.outputs[0]?.text()) ?? "";
    expect(text).toContain("<kbd>x</kbd>");
    expect(text).toContain("<b>ts</b>");
    expect(text).toContain('title: "A"');
  });

  test("fails with a code frame on a Markdown error", async () => {
    const result = await build({ "entry.ts": 'export { default } from "./a.md";\n', "a.md": "::Missing\n" });
    expect(result.success).toBe(false);
    expect(result.logs.map(String).join("\n")).toContain("error WHIP6004");
  });

  test("highlights @markdown blocks in templates with the config's highlighter", async () => {
    const settings: ProjectSettings = {
      markdown: { highlight: (_code, lang) => `<i>${lang}</i>` },
      content: {},
      prerender: undefined,
    };
    const result = await build(
      { "entry.ts": 'export { default } from "./A.whip";\n', "A.whip": "@markdown\n  ```js\n  x\n  ```\n" },
      settings,
    );
    expect((await result.outputs[0]?.text()) ?? "").toContain("<i>js</i>");
  });
});

describe("content()", () => {
  const root = mkdtempSync(join(import.meta.dir, ".content-"));
  roots.push(root);
  writeFileSync(join(root, "x.txt"), "");
  mkdirSync(join(root, "posts", "notes"), { recursive: true });
  writeFileSync(join(root, "posts", "notes", "a.md"), "---\ntitle: A\norder: 2\n---\nHi\n");
  writeFileSync(join(root, "posts", "notes", "b.md"), "---\ntitle: B\norder: 1\n---\nHo\n");

  test("reads the configured directory, schema and sort, and keeps the entries", async () => {
    configureContent({
      root,
      content: {
        dir: "posts",
        collections: {
          notes: { schema: t.Object({ title: t.String(), order: t.Number() }), sort: "order", order: "asc" },
        },
      },
      markdown: {},
    });
    expect(contentDir()).toBe(join(root, "posts"));
    const notes = await content("notes");
    expect(notes.map((note) => note.slug)).toEqual(["b", "a"]);
    expect(await content("notes")).toBe(notes);
  });

  test("options passed in the call replace the config's", async () => {
    const notes = await content("notes", { schema: t.Object({ title: t.String(), order: t.Number() }), sort: "title" });
    expect(notes.map((note) => note.data.title)).toEqual(["B", "A"]);
    await expect(content("notes", { schema: t.Object({ date: t.Date() }) })).rejects.toThrow("problem");
  });

  test("a failed read is not kept", async () => {
    configureContent({
      root,
      content: { dir: "posts", collections: { notes: { schema: t.Object({ x: t.String() }) } } },
      markdown: {},
    });
    await expect(content("notes")).rejects.toThrow("problem");
    configureContent({ root, content: { dir: "posts" }, markdown: {} });
    expect(await content("notes")).toHaveLength(2);
  });
});

describe("page info", () => {
  test("the title comes from the route, then the frontmatter, then the first # heading", () => {
    const exports = { frontmatter: { title: "Front" }, headings: [{ depth: 1, text: "Heading", id: "heading" }] };
    expect(pageInfo(exports, { title: "Route" }, "/").title).toBe("Route");
    expect(pageInfo(exports, { title: 1 }, "/").title).toBe("Front");
    expect(pageInfo({ ...exports, frontmatter: {} }, undefined, "/").title).toBe("Heading");
    expect(pageInfo({ frontmatter: {}, headings: [] }, undefined, "/x")).toEqual({
      title: null,
      path: "/x",
      description: null,
      image: null,
      url: null,
      locale: null,
      alternates: [],
      locales: [],
      type: "website",
      article: null,
      frontmatter: {},
      headings: [],
    });
  });

  test("exports are read defensively", () => {
    expect(pageExports(null)).toEqual({ frontmatter: {}, headings: [] });
    expect(pageExports({ frontmatter: [1], headings: [{ depth: 1, text: "a", id: "a" }, { text: 2 }] })).toEqual({
      frontmatter: {},
      headings: [{ depth: 1, text: "a", id: "a" }],
    });
  });
});

describe(".md routes", () => {
  test("follow the .whip naming rules and clash with a .whip file of the same route", () => {
    const root = project({
      "pages/index.md": "# Home",
      "pages/docs/[slug].md": "# Doc",
      "pages/404.md": "# Missing",
      "pages/_draft.md": "# Draft",
      "pages/notes.txt": "",
    });
    const table = scanPages(join(root, "pages"));
    expect(table.pages.map((page) => page.path)).toEqual(["/", "/docs/:slug"]);
    expect(table.notFound.has("")).toBe(true);
    const clash = project({ "pages/about.md": "# A", "pages/about.whip": "p A" });
    expect(() => scanPages(join(clash, "pages"))).toThrow("same route");
  });
});

describe("prerender helpers", () => {
  test("paths map to index.html files", () => {
    expect(prerenderedPath("/")).toEqual(["index.html"]);
    expect(prerenderedPath("/docs/intro/")).toEqual(["docs", "intro", "index.html"]);
    expect(prerenderedPath("/../x")).toBeNull();
  });

  test("links to other pages of the site, without files, queries or fragments", () => {
    expect(linkTarget("../guide#setup", "/docs/intro")).toBe("/guide");
    expect(linkTarget("/blog/?page=2", "/")).toBe("/blog");
    expect(linkTarget("https://example.com/", "/")).toBeNull();
    expect(linkTarget("/style.css", "/")).toBeNull();
    expect(linkTarget("http://[bad", "/")).toBeNull();
    expect(linkTarget("mailto:a@b.c", "/")).toBeNull();
  });

  test("exclude patterns", () => {
    expect(isExcluded("/admin/users", ["/admin/*"])).toBe(true);
    expect(isExcluded("/admin", ["/admin"])).toBe(true);
    expect(isExcluded("/administrator", ["/admin"])).toBe(false);
  });

  test("the mode comes from the environment", () => {
    expect(prerenderMode({ WHIPPET_PRERENDER: "all" })).toBe("all");
    expect(prerenderMode({ WHIPPET_PRERENDER: "marked" })).toBe("marked");
    expect(prerenderMode({ WHIPPET_PRERENDER: "x" })).toBeNull();
  });

  test("the build mode: flag, config, or marked .md pages", async () => {
    const root = project({ "app/pages/a.md": "---\ntitle: A\nprerender: true\n---\n# A\n", "app/pages/b.md": "# B\n" });
    expect(await buildPrerenderMode(root, [], undefined, true)).toBe("all");
    expect(await buildPrerenderMode(root, [], { routes: [] }, false)).toBe("all");
    expect(await buildPrerenderMode(root, ["app/pages/a.md"], false, false)).toBeNull();
    expect(await buildPrerenderMode(root, ["app/pages/b.md", "app/pages/a.md"], undefined, false)).toBe("marked");
    expect(await buildPrerenderMode(root, ["app/pages/b.md", "app/content/a.md"], undefined, false)).toBeNull();
  });

  test("prerender writes pages, refuses to overwrite public files and reports bad answers", async () => {
    const out = project({ "taken/index.html": "mine" });
    const pages: Record<string, Response> = {
      "/": new Response('<a href="/a">a</a><a href="/taken">t</a><a href="/gone">g</a>', {
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
      "/a": new Response("<p>a</p>", { headers: { "content-type": "text/html" } }),
      "/taken": new Response("<p>t</p>", { headers: { "content-type": "text/html" } }),
      "/data": new Response("{}", { headers: { "content-type": "application/json" } }),
    };
    const handle = (request: Request): Promise<Response> =>
      Promise.resolve(pages[new URL(request.url).pathname] ?? new Response("", { status: 404 }));
    const result = await prerender(handle, { paths: ["/", "/data", "/../x"], crawl: true, exclude: [] }, out);
    expect(result.written).toEqual(["/", "/a"]);
    expect(result.errors.join("\n")).toContain("/data: answered 200 application/json");
    expect(result.errors.join("\n")).toContain("/../x: this path cannot be written");
    expect(result.errors.join("\n")).toContain("taken");
    expect(result.warnings.join("\n")).toContain("/gone (linked from /): answered 404");
    const served = await prerenderedFiles(out)(new Request("http://localhost/a"));
    expect(await served?.text()).toBe("<p>a</p>");
    expect(await prerenderedFiles(out)(new Request("http://localhost/a", { method: "POST" }))).toBeNull();
    expect(await prerenderedFiles(out)(new Request("http://localhost/a?x"))).toBeNull();
    expect(await prerenderedFiles(out)(new Request("http://localhost/nope"))).toBeNull();
    expect(await prerenderedFiles(out)(new Request("http://localhost/%2e%2e/x"))).toBeNull();
    // After a refused form post the page renders, so it can show the messages (decision 0913).
    for (const cookie of ["whippet-form=sealed", "theme=dark; __Secure-whippet-form=sealed"]) {
      expect(await prerenderedFiles(out)(new Request("http://localhost/a", { headers: { cookie } }))).toBeNull();
    }
    const other = await prerenderedFiles(out)(new Request("http://localhost/a", { headers: { cookie: "theme=dark" } }));
    expect(other?.status).toBe(200);
  });

  test("a listed path with a file extension is written as that file, whatever its type (decision 0911)", async () => {
    const out = project({ "robots.txt": "mine" });
    const answers: Record<string, () => Response> = {
      "/feed.xml": () => new Response("<rss/>", { headers: { "content-type": "application/rss+xml" } }),
      "/fr/search.json": () => Response.json([1, 2]),
      "/robots.txt": () => new Response("User-agent: *"),
      "/missing.json": () => new Response("", { status: 404 }),
      "/": () =>
        new Response('<a href="/linked.xml">feed</a>', { headers: { "content-type": "text/html; charset=utf-8" } }),
    };
    const handle = (request: Request): Promise<Response> =>
      Promise.resolve(answers[new URL(request.url).pathname]?.() ?? new Response("", { status: 404 }));
    const paths = ["/", "/feed.xml", "/fr/search.json", "/robots.txt", "/missing.json"];
    const result = await prerender(handle, { paths, crawl: true, exclude: [] }, out);
    expect(result.written).toEqual(["/"]);
    expect(result.files).toEqual(["/feed.xml", "/fr/search.json"]);
    expect(await Bun.file(join(out, "feed.xml")).text()).toBe("<rss/>");
    expect(await Bun.file(join(out, "fr", "search.json")).json()).toEqual([1, 2]);
    // A file from public/ is never overwritten; a listed file that does not answer 200 fails; a linked one is
    // not followed.
    expect(await Bun.file(join(out, "robots.txt")).text()).toBe("mine");
    expect(result.errors.join("\n")).toContain("/robots.txt:");
    expect(result.errors.join("\n")).toContain("/missing.json: answered 404");
    expect(result.warnings).toEqual([]);
  });

  test("a page missing in its language is skipped, not an error (decision 0922)", async () => {
    const out = project({});
    const html = { "content-type": "text/html; charset=utf-8" };
    const handle = (request: Request): Promise<Response> =>
      Promise.resolve(
        new URL(request.url).pathname === "/fr/story"
          ? new Response("", { status: 404, headers: { "x-whippet-missing-locale": "1", ...html } })
          : new Response("<p>story</p>", { headers: html }),
      );
    const result = await prerender(handle, { paths: ["/story", "/fr/story"], crawl: false, exclude: [] }, out);
    expect(result.written).toEqual(["/story"]);
    expect(result.skipped).toEqual(["/fr/story"]);
    expect(result.errors).toEqual([]);
  });

  test("the plan lists pages without parameters, the config's routes and .md flags", async () => {
    const root = inside({
      "app/pages/index.whip": "p Home",
      "app/pages/[id].whip": "p Id",
      "app/pages/hidden.md": "---\nprerender: false\n---\n# Hidden\n",
      "app/pages/admin/index.whip": "p Admin",
    });
    const plan = await planPrerender(
      { prerender: { routes: () => ["/7", "/"], exclude: ["/admin*"], crawl: false } },
      root,
      "all",
    );
    expect(plan).toEqual({ paths: ["/", "/7"], crawl: false, exclude: ["/admin*"] });
    expect(await planPrerender({ pages: "nowhere/pages" }, root, "all")).toEqual({
      paths: [],
      crawl: true,
      exclude: [],
    });
    expect((await planPrerender({}, root, "marked")).paths).toEqual([]);
  });

  test("the plan has a Markdown page's language variants under its own path (decision 0922)", async () => {
    const root = inside({
      "app/pages/about.md": "# About\n",
      "app/pages/about.fr.md": "# À propos\n",
    });
    const plan = await planPrerender({ i18n: { locales: ["en", "fr"], defaultLocale: "en" } }, root, "all");
    expect(plan.paths).toEqual(["/about", "/fr/about"]);
  });

  test("exclude patterns apply in every locale unless they name one (decision 0926)", async () => {
    const root = inside({
      "app/pages/index.whip": "p Home",
      "app/pages/newsletter/confirm.whip": "p Confirm",
      "app/pages/drafts.whip": "p Drafts",
    });
    const config = {
      i18n: { locales: ["en", "fr"], defaultLocale: "en" },
      prerender: { exclude: ["/newsletter/*", "/fr/drafts"] },
    };
    const plan = await planPrerender(config, root, "all");
    expect(plan.paths).toEqual(["/", "/fr", "/drafts"]);
    expect(plan.exclude).toEqual(["/newsletter/*", "/fr/drafts", "/fr/newsletter/*"]);
  });

  test("prerenderBuilt reports through the console and returns the exit code", async () => {
    const root = project({ "app/pages/index.whip": "p Home" });
    const app = { handle: () => Promise.resolve(new Response("x", { status: 500 })) };
    const framework = { loadConfig: () => Promise.resolve({}), createApp: () => Promise.reject(new Error("unused")) };
    const errors: string[] = [];
    const original = console.error;
    console.error = (text: string) => errors.push(text);
    try {
      // Only `handle` is used; the stand-in has the part of the Elysia type the pass needs.
      expect(await prerenderBuilt(app as never, framework, root, "all")).toBe(1);
    } finally {
      console.error = original;
    }
    expect(errors.join("\n")).toContain("error: /: answered 500");
  });
});
