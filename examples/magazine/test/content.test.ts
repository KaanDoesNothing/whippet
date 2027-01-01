/**
 * The magazine's content and queries, as a script or test sees them after `loadConfig` (decision 0912): every file
 * has valid frontmatter in both languages, pagination and related stories, and feeds that are well formed.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { loadConfig } from "whippet-lang/config";
import { fold, searchIndex, storyFeed } from "../app/feeds";
import { articles, authors, LOCALES, paginate, related, tagCounts } from "../app/magazine";
import { prerenderPaths } from "../app/paths";
import { photo, photoNames } from "../app/photos";

const root = join(import.meta.dir, "..");
// The config reads the secret when it is first imported, and a later createTestApp in the same run reuses that
// import, so set it before loading the config here.
Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";

beforeAll(async () => {
  await loadConfig(root);
});

describe("collections", () => {
  test("every article but one and every author exists in both languages, with decoded dates", async () => {
    const [en, fr] = [await articles("en"), await articles("fr")];
    expect(en.length).toBe(11);
    // One story is in English only (decision 0922); each entry says which languages have it.
    const englishOnly = en.filter((found) => found.entry.locales?.length === 1);
    expect(englishOnly.map((found) => [found.slug, found.entry.locales])).toEqual([["tide-tables", ["en"]]]);
    expect(fr.map((found) => found.slug)).toEqual(
      en.filter((found) => found.slug !== "tide-tables").map((found) => found.slug),
    );
    for (const found of [...en, ...fr]) {
      expect(found.entry.data.date).toBeInstanceOf(Date);
      expect(found.entry.readingTime).toBeGreaterThanOrEqual(1);
      expect(found.locale).toBe(found.entry.locale === "fr" ? "fr" : "en");
    }
    expect((await authors("fr")).map((person) => person.slug)).toEqual((await authors("en")).map((p) => p.slug));
  });

  test("every article names a photo and an author that exist", async () => {
    const people = new Set((await authors("en")).map((person) => person.slug));
    for (const locale of LOCALES) {
      for (const found of await articles(locale)) {
        expect(photoNames).toContain(found.entry.data.image);
        expect(people.has(found.entry.data.author)).toBe(true);
      }
    }
    // Photos are big enough for the largest `sizes` slot (62rem at 2x would want more; 1600 is the source).
    for (const name of photoNames) expect(photo(name).width).toBe(1600);
  });
});

describe("queries", () => {
  test("pages of four, newest first; a page past the end is null", async () => {
    const list = await articles("en");
    expect(paginate(list, 1)?.items.map((found) => found.slug)).toEqual([
      "salt-marsh",
      "night-ferry",
      "orchard",
      "kiln",
    ]);
    expect(paginate(list, 3)).toMatchObject({ number: 3, count: 3 });
    expect(paginate(list, 3)?.items).toHaveLength(3);
    expect(paginate(list, 4)).toBeNull();
    expect(paginate(list, 0)).toBeNull();
    expect(paginate([], 1)).toEqual({ items: [], number: 1, count: 1 });
  });

  test("related stories share tags first, never the story itself", async () => {
    const list = await articles("en");
    const kiln = list.find((found) => found.slug === "kiln");
    if (kiln === undefined) throw new Error("no kiln");
    const more = related(kiln, list).map((found) => found.slug);
    expect(more).not.toContain("kiln");
    expect(more.slice(0, 2).sort()).toEqual(["loom", "terraces"]);
  });

  test("tags are counted, most used first", async () => {
    const counts = tagCounts(await articles("en"));
    expect(counts.slice(0, 2)).toEqual([
      { tag: "coast", count: 3 },
      { tag: "craft", count: 3 },
    ]);
    expect(counts.reduce((sum, item) => sum + item.count, 0)).toBe(20);
  });

  test("prerender paths cover every article, author, tag and page in both languages", async () => {
    const paths = await prerenderPaths();
    expect(paths).toContain("/articles/kiln");
    expect(paths).toContain("/fr/articles/kiln");
    expect(paths).toContain("/fr/page/3");
    expect(paths).toContain("/fr/tags/craft");
    expect(paths).toContain("/fr/feed.xml");
    expect(paths).not.toContain("/page/1");
  });
});

describe("feeds and search", () => {
  test("RSS has absolute links from site.url and escapes text", async () => {
    const rss = await storyFeed("fr", "rss");
    expect(rss.startsWith('<?xml version="1.0" encoding="utf-8"?>')).toBe(true);
    expect(rss).toContain("<language>fr</language>");
    expect(rss).toContain("<link>https://magazine.example.com/fr/articles/salt-marsh</link>");
    expect(rss).toContain("l&apos;est de Fernwick");
    expect(rss.match(/<item>/g)).toHaveLength(10);
    expect(rss).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
  });

  test("Atom has one entry per story with an id, dates and an author", async () => {
    const atom = await storyFeed("en", "atom");
    expect(atom).toContain('<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">');
    expect(atom).toContain(
      '<link rel="self" type="application/atom+xml" href="https://magazine.example.com/atom.xml"/>',
    );
    expect(atom.match(/<entry>/g)).toHaveLength(11);
    expect(atom).toContain("<published>2026-11-28T00:00:00.000Z</published>");
    expect(atom).toContain("<author><name>Ines Vautrin</name></author>");
  });

  test("the search index folds accents and names tags in the index's language", async () => {
    const index = await searchIndex("fr");
    const marsh = index.find((entry) => entry.url === "/fr/articles/salt-marsh");
    expect(marsh?.text).toContain("maree basse");
    expect(marsh?.text).toContain("marche");
    expect(fold("Écrivez À")).toBe("ecrivez a");
    // Small enough to load whole.
    expect(JSON.stringify(index).length).toBeLessThan(8000);
  });
});
