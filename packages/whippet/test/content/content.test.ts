/**
 * Content collections: slugs, reading time, schema validation and decoding, sorting, tables of contents,
 * and loading from disk.
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { t } from "elysia";
import { recordBuiltModules } from "../../src/built-modules";
import { compileMarkdown } from "../../src/compiler/markdown";
import { loadConfig } from "../../src/config";
import { configureSite, siteUrl } from "../../src/router/site-url";
import { withLocale } from "../../src/i18n/context";
import {
  collection,
  CollectionError,
  configureContent,
  content,
  loadCollection,
  readingTime,
  renderEntry,
  slugFromPath,
  tableOfContents,
  type CollectionConfig,
  type ContentSource,
  type MarkdownComponent,
} from "../../src/content";

const FIXTURES = join(import.meta.dir, "fixtures");
const RUNTIME = join(import.meta.dir, "../../src/server/runtime.ts").replaceAll("\\", "/");

// A stand-in for the `.md` loader, which belongs to the Bun plugin: compiles fixture files on import.
Bun.plugin({
  name: "test-markdown-fixtures",
  setup(build) {
    build.onLoad({ filter: /[\\/]test[\\/]content[\\/]fixtures[\\/].*\.md$/ }, async ({ path }) => {
      const { code } = compileMarkdown(await Bun.file(path).text(), { filename: path, id: path });
      return { contents: code.replace(`from "whippet-lang/runtime"`, `from ${JSON.stringify(RUNTIME)}`), loader: "ts" };
    });
  },
});

const noPage = (): Promise<MarkdownComponent> => Promise.reject(new Error("not loaded in this test"));

const source = (path: string, frontmatter: Record<string, unknown>, words = 10): ContentSource => ({
  file: `content/blog/${path}`,
  path,
  frontmatter,
  headings: [],
  words,
  load: noPage,
});

describe("entries", () => {
  test("slugs come from the path", () => {
    expect(slugFromPath("2026/hello.md")).toBe("2026/hello");
    expect(slugFromPath("guide\\index.md")).toBe("guide");
    expect(slugFromPath("index.md")).toBe("");
    expect(slugFromPath("notes")).toBe("notes");
  });

  test("reading time is whole minutes, at least one", () => {
    expect(readingTime(0)).toBe(1);
    expect(readingTime(200)).toBe(1);
    expect(readingTime(201)).toBe(2);
    expect(readingTime(300, 100)).toBe(3);
  });
});

describe("collection", () => {
  const sources = [
    source("old.md", { title: "Old", date: "2025-01-01" }, 450),
    source("new.md", { title: "New", date: "2026-06-01" }),
    source("undated.md", { title: "Undated" }),
    source("mid.md", { title: "Mid", date: "2025-06-01", slug: "custom/mid" }),
  ];

  test("without a schema, data is the frontmatter, sorted by date, newest first, undated last", () => {
    const entries = collection("blog", sources);
    expect(entries.map((entry) => entry.slug)).toEqual(["new", "custom/mid", "old", "undated"]);
    expect(entries[2]?.readingTime).toBe(3);
    expect(entries[0]?.data).toEqual({ title: "New", date: "2026-06-01" });
  });

  test("order and sort key can be chosen", () => {
    expect(collection("blog", sources, { order: "asc" }).map((e) => e.slug)).toEqual([
      "old",
      "custom/mid",
      "new",
      "undated",
    ]);
    expect(collection("blog", sources, { sort: "title", order: "asc" }).map((e) => e.slug)).toEqual([
      "custom/mid",
      "new",
      "old",
      "undated",
    ]);
  });

  test("a compare function replaces the key", () => {
    const entries = collection("blog", sources, { sort: (a, b) => a.words - b.words });
    expect(entries.map((e) => e.slug)).toEqual(["custom/mid", "new", "undated", "old"]);
  });

  test("numbers, dates and other values compare sensibly", () => {
    const mixed = [
      source("a.md", { n: 2, d: new Date("2026-01-01"), o: { x: 1 } }),
      source("b.md", { n: 10, d: new Date("2025-01-01"), o: { x: 2 } }),
      source("c.md", { n: 2, d: new Date("2026-01-01"), o: null }),
    ];
    expect(collection("x", mixed, { sort: "n" }).map((e) => e.slug)).toEqual(["b", "a", "c"]);
    expect(collection("x", mixed, { sort: "d", order: "asc" }).map((e) => e.slug)).toEqual(["b", "a", "c"]);
    expect(collection("x", mixed, { sort: "o", order: "asc" }).map((e) => e.slug)).toEqual(["a", "b", "c"]);
  });

  test("a schema validates and decodes the frontmatter, and types the data", () => {
    const schema = t.Object({ title: t.String(), date: t.Optional(t.Date()), slug: t.Optional(t.String()) });
    const entries = collection("blog", sources, { schema });
    // The schema's decoded type: a Date, not the YAML string.
    const date = entries[0]?.data.date;
    expect(date).toBeInstanceOf(Date);
    expect(date?.toISOString()).toBe("2026-06-01T00:00:00.000Z");
  });

  test("every frontmatter problem is listed in one error", () => {
    const schema = t.Object({ title: t.String(), date: t.String() });
    const bad = [
      source("a.md", { title: 3, date: "x" }),
      source("b.md", { date: "y" }),
      source("ok.md", { title: "", date: "" }),
    ];
    let error: unknown;
    try {
      collection("blog", bad, { schema });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(CollectionError);
    const issues = error instanceof CollectionError ? error.issues : [];
    expect(issues.map((issue) => [issue.file, issue.path])).toEqual([
      ["content/blog/a.md", "/title"],
      ["content/blog/b.md", "/title"],
    ]);
    expect(String(error)).toContain('The collection "blog" has 2 problem(s):');
    expect(String(error)).toContain("content/blog/a.md /title: Expected string");
  });

  test("two entries with the same slug are an error", () => {
    const twice = [source("a/index.md", {}), source("a.md", {})];
    expect(() => collection("blog", twice)).toThrow('has the slug "a", already used by content/blog/a/index.md');
  });
});

describe("tableOfContents", () => {
  const headings = [
    { depth: 1, text: "Title", id: "title" },
    { depth: 2, text: "Install", id: "install" },
    { depth: 3, text: "Bun", id: "bun" },
    { depth: 4, text: "Deep", id: "deep" },
    { depth: 2, text: "Use", id: "use" },
    { depth: 4, text: "Skipped a level", id: "skipped" },
  ];

  test("nests levels 2 and 3 by default", () => {
    expect(tableOfContents(headings)).toEqual([
      {
        depth: 2,
        text: "Install",
        id: "install",
        children: [{ depth: 3, text: "Bun", id: "bun", children: [] }],
      },
      { depth: 2, text: "Use", id: "use", children: [] },
    ]);
  });

  test("a skipped level nests under the nearest shallower heading", () => {
    const toc = tableOfContents(headings, { minDepth: 1, maxDepth: 4 });
    expect(toc[0]?.children.map((item) => item.id)).toEqual(["install", "use"]);
    expect(toc[0]?.children[1]?.children.map((item) => item.id)).toEqual(["skipped"]);
  });
});

describe("loadCollection", () => {
  const schema = t.Object({
    title: t.String(),
    date: t.Date(),
    tags: t.Optional(t.Array(t.String())),
    slug: t.Optional(t.String()),
  });

  test("reads, compiles, validates and sorts every .md file", async () => {
    const posts = await loadCollection(FIXTURES, "blog", { schema });
    expect(posts.map((post) => [post.slug, post.path, post.file])).toEqual([
      ["2026/second", "2026/second.md", "blog/2026/second.md"],
      ["first", "first.md", "blog/first.md"],
      ["guide", "2026/index.md", "blog/2026/index.md"],
    ]);
    expect(posts[1]?.headings.map((heading) => heading.id)).toEqual(["first-post", "details"]);
    expect(posts[1]?.words).toBe(10);
    expect(posts[0]?.data.tags).toEqual(["news"]);
  });

  test("an entry's page loads and renders", async () => {
    const posts = await loadCollection(FIXTURES, "blog", { highlight: (code) => code, allowHtml: false });
    const first = posts.find((post) => post.slug === "first");
    const page = await first?.load();
    expect(await page?.render({})).toBe(
      '<h1 id="first-post">First post</h1>\n<p>Hello there, this is the first post.</p>\n<h2 id="details">Details</h2>\n',
    );
  });

  test("renderEntry renders an entry outside a page, for a feed (decision 0921)", async () => {
    const posts = await loadCollection(FIXTURES, "blog", { highlight: (code) => code, allowHtml: false });
    const first = posts.find((post) => post.slug === "first");
    expect(first === undefined ? "" : await renderEntry(first)).toBe(
      '<h1 id="first-post">First post</h1>\n<p>Hello there, this is the first post.</p>\n<h2 id="details">Details</h2>\n',
    );
  });

  test("a pattern selects files", async () => {
    const posts = await loadCollection(FIXTURES, "blog", { pattern: "*.md" });
    expect(posts.map((post) => post.slug)).toEqual(["first"]);
  });

  test("compile errors are collection errors with the compiler's message", async () => {
    const error: unknown = await loadCollection(FIXTURES, "broken").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CollectionError);
    expect(String(error)).toContain("error WHIP6004: `Missing` is not imported.");
    expect(String(error)).toContain("--> broken/bad.md:5:3");
  });

  test("schema errors name the file", async () => {
    const error: unknown = await loadCollection(FIXTURES, "invalid", { schema }).catch((caught: unknown) => caught);
    const issues = error instanceof CollectionError ? error.issues : [];
    expect(issues.map((issue) => issue.file)).toContain("invalid/a.md");
    expect(issues.map((issue) => issue.file)).toContain("invalid/b.md");
  });

  test("a name must stay inside the content directory", async () => {
    await expect(loadCollection(FIXTURES, "../fixtures")).rejects.toThrow(TypeError);
    await expect(loadCollection(FIXTURES, join(FIXTURES, "blog"))).rejects.toThrow(TypeError);
  });

  test("in a built app, entries come from the bundled modules without compiling (decision 0880)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "whippet-built-content-"));
    try {
      // Neither file compiles: a built server must not try, since it may have no compiler parser to load.
      const broken = await Bun.file(join(FIXTURES, "broken", "bad.md")).text();
      await Bun.write(join(dir, "posts", "a.md"), broken);
      await Bun.write(join(dir, "posts", "b.md"), broken);
      recordBuiltModules(
        new Map([
          [
            join(dir, "posts", "a.md"),
            { frontmatter: { title: "A" }, headings: [{ depth: 1, text: "A", id: "a" }], words: 450 },
          ],
          // A module without the metadata exports (an older build) is compiled as in development.
          [join(dir, "posts", "b.md"), { frontmatter: { title: "B" } }],
        ]),
      );
      const error: unknown = await loadCollection(dir, "posts").catch((caught: unknown) => caught);
      expect(error instanceof CollectionError ? error.issues.map((issue) => issue.file) : error).toEqual([
        "posts/b.md",
      ]);
      const [entry] = await loadCollection(dir, "posts", { pattern: "a.md" });
      expect(entry?.data).toEqual({ title: "A" });
      expect(entry?.headings).toEqual([{ depth: 1, text: "A", id: "a" }]);
      expect(entry?.readingTime).toBe(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a compiled page exports its word count", () => {
    const { code, words } = compileMarkdown("# Hi\n\nOne two three.\n", { filename: "hi.md", id: "hi" });
    expect(words).toBe(4);
    expect(code).toContain("export const words: number = 4;");
  });

  test("load() imports the file through the Bun plugin's .md loader", async () => {
    // `unloaded/` is outside the stand-in loader's filter; the `.md` loader of `whippet-lang/bun` compiles it.
    const [entry] = await loadCollection(import.meta.dir, "unloaded");
    const page = await entry?.load();
    expect(page?.name).toBe("plain");
  });
});

describe("content() after loadConfig", () => {
  test("a script or unit test that loads the config gets the collections' schemas (decision 0912)", async () => {
    try {
      await loadConfig(join(import.meta.dir, "project"));
      const [note] = await content("notes");
      // Decoded by the schema, as inside the app: before, this was the raw frontmatter.
      expect(note?.data).toEqual({ title: "First note", date: new Date("2026-03-04") });
      expect(Reflect.get(note?.data ?? {}, "date") instanceof Date).toBe(true);
      // Links for feeds and emails use site.url, not localhost.
      expect(siteUrl("/notes/first")).toBe("https://notes.example.com/notes/first");
    } finally {
      configureContent({ root: process.cwd(), content: {}, markdown: {} });
      configureSite(null);
    }
  });
});

describe("collections with i18n (decision 0922)", () => {
  const i18n = { locales: ["en", "fr"], defaultLocale: "en" };
  const setupWith = (collections: Record<string, CollectionConfig>, languages: typeof i18n | null = i18n) => {
    configureContent({
      root: import.meta.dir,
      content: { dir: "fixtures", collections },
      markdown: {},
      i18n: languages,
    });
  };
  const reset = () => {
    configureContent({ root: process.cwd(), content: {}, markdown: {} });
  };

  test("answer one language's entries, slugs without the folder, and the languages of each slug", async () => {
    try {
      setupWith({ stories: { i18n: true } });
      // Outside a request: the default language.
      const english = await content("stories");
      expect(english.map((entry) => [entry.slug, entry.locale, entry.locales])).toEqual([
        ["kiln", "en", ["en", "fr"]],
        ["harbour", "en", ["en"]],
      ]);
      const french = await content("stories", "fr");
      expect(french.map((entry) => [entry.slug, entry.data.title, entry.locales])).toEqual([
        ["kiln", "Le four", ["en", "fr"]],
      ]);
      // Inside a request: the request's language.
      const config = { ...i18n, strategy: "prefix_except_default" as const, messages: "", detect: false };
      const state = { locale: "fr", config, messages: new Map(), fallback: new Map() };
      const inRequest = await withLocale(state, () => content("stories"));
      expect(inRequest.map((entry) => entry.slug)).toEqual(["kiln"]);
      await expect(content("stories", "de")).rejects.toThrow('"de" is not one of the site\'s locales');
    } finally {
      reset();
    }
  });

  test("a file outside the language folders, a missing i18n config and a language for a plain collection fail", async () => {
    try {
      setupWith({ blog: { i18n: true } });
      await expect(content("blog")).rejects.toThrow(
        "not in a language folder. Move each file to blog/<locale>/ (en, fr)",
      );
      setupWith({ stories: { i18n: true } }, null);
      await expect(content("stories")).rejects.toThrow(
        "the collection has i18n: true, but whippet.config.ts has no i18n",
      );
      setupWith({});
      expect(() => content("blog", "fr")).toThrow("only a collection with i18n: true has languages");
    } finally {
      reset();
    }
  });
});
