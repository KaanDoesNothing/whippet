/**
 * The static edition, as a static host serves it: every page is a file, every link and image in every page points
 * at a file of the build, images reserve their space, no script blocks rendering (but the color mode script, by
 * design), each page stays within its weight budget, and the feeds, sitemap, robots.txt and 404 page are there.
 */
import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { buildEdition, lastStaticLog, publicDir } from "./builds";

setDefaultTimeout(180_000);

/** HTML + CSS + JS of one page, gzipped, in bytes. See README.md for the numbers. */
export const PAGE_BUDGET = 24 * 1024;
/** The same for a page without the search island, which loads no browser runtime (decision 0925). */
export const PLAIN_PAGE_BUDGET = 8 * 1024;

interface Tag {
  readonly name: string;
  readonly attributes: Record<string, string>;
  readonly inHead: boolean;
}

/** Every element of interest in `html`, with its attributes, read with Bun's HTMLRewriter. */
async function tagsOf(html: string): Promise<Tag[]> {
  const tags: Tag[] = [];
  let inHead = false;
  const rewriter = new HTMLRewriter()
    .on("head", {
      element(element) {
        inHead = true;
        element.onEndTag(() => {
          inHead = false;
        });
      },
    })
    .on("a, link, img, script, source", {
      element(element) {
        tags.push({ name: element.tagName, attributes: Object.fromEntries(element.attributes), inHead });
      },
    });
  await rewriter.transform(new Response(html)).text();
  return tags;
}

/** Every file under `dir`, relative, with `/`. */
function files(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
}

/** The file a site path names on a static host, or `null`. */
function fileOf(path: string): string | null {
  for (const candidate of [path, `${path.replace(/\/$/, "")}/index.html`]) {
    const file = join(publicDir, decodeURIComponent(candidate));
    if (statSync(file, { throwIfNoEntry: false })?.isFile() === true) return file;
  }
  return null;
}

let pages: string[] = [];

beforeAll(async () => {
  await buildEdition("static");
  pages = files(publicDir).filter((file) => file.endsWith(".html"));
});

describe("the static edition", () => {
  test("has every page in both languages, the feeds, the sitemap, robots.txt and a 404 page", () => {
    for (const file of [
      "index.html",
      "fr/index.html",
      "fr/articles/kiln/index.html",
      "page/3/index.html",
      "fr/tags/craft/index.html",
      "authors/tomasz-brell/index.html",
      "feed.xml",
      "fr/atom.xml",
      "search.json",
      "sitemap.xml",
      "robots.txt",
      "404.html",
      "_headers",
    ]) {
      expect(fileOf(`/${file}`)).not.toBeNull();
    }
    // Forms need a server: the static edition says so instead of offering a form that cannot be sent.
    expect(pages).toContain("contact/index.html");
    const contact = readFileSync(join(publicDir, "contact", "index.html"), "utf8");
    expect(contact).toContain("mailto:desk@magazine.example.com");
    expect(contact).not.toContain('action="/api/contact"');
    expect(pages.length).toBeGreaterThan(60);
  });

  test("a story in English only has no French file and no French entry in the sitemap (decision 0922)", async () => {
    expect(fileOf("/articles/tide-tables")).not.toBeNull();
    expect(fileOf("/fr/articles/tide-tables")).toBeNull();
    expect(lastStaticLog).toContain("skipped 1 page missing in its language");
    const sitemap = await Bun.file(join(publicDir, "sitemap.xml")).text();
    expect(sitemap).toContain("<loc>https://magazine.example.com/articles/tide-tables</loc>");
    expect(sitemap).not.toContain("/fr/articles/tide-tables");
    // about.fr.md is the French About page.
    expect(readFileSync(join(publicDir, "fr", "about", "index.html"), "utf8")).toContain("À propos de la Revue");
  });

  test("a 404 page per language, and exclude patterns in every language (decision 0926)", () => {
    const french = readFileSync(join(publicDir, "fr", "404.html"), "utf8");
    expect(french).toContain('<html lang="fr">');
    expect(french).toContain("Page introuvable");
    expect(readFileSync(join(publicDir, "404.html"), "utf8")).toContain('<html lang="en">');
    expect(lastStaticLog).toContain("wrote 404.html, fr/404.html");
    // "/newsletter/*" leaves out the French confirmation page too.
    expect(fileOf("/newsletter/confirm")).toBeNull();
    expect(fileOf("/fr/newsletter/confirm")).toBeNull();
  });

  test("every preview image's text is in the preview font: no glyph warning (decision 0923)", () => {
    expect(lastStaticLog).toContain("generated files");
    expect(lastStaticLog).not.toContain("no font in og.fonts has");
  });

  test("the build names each server part it left out (decision 0920)", () => {
    expect(lastStaticLog).toContain("building without the parts that need a server");
    expect(lastStaticLog).toContain("app/server.ts:");
    expect(lastStaticLog).toContain("app/api/contact.ts (server route)");
    expect(lastStaticLog).toContain("app/api/newsletter.ts (server route)");
  });

  test("every link, image, stylesheet and script points at a file of the build", async () => {
    const broken: string[] = [];
    for (const page of pages) {
      const html = await Bun.file(join(publicDir, page)).text();
      for (const tag of await tagsOf(html)) {
        const urls = [tag.attributes.href, tag.attributes.src, ...(tag.attributes.srcset ?? "").split(",")]
          .map((value) => value?.trim().split(" ")[0])
          .filter((value): value is string => value !== undefined && value !== "");
        for (const url of urls) {
          if (/^(?:https?:|mailto:|#)/.test(url)) continue;
          const path = new URL(url, `http://host/${page}`).pathname;
          if (fileOf(path) === null) broken.push(`${page}: ${url}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  test("every image has a width and a height, so nothing moves when it loads", async () => {
    for (const page of pages) {
      for (const tag of await tagsOf(await Bun.file(join(publicDir, page)).text())) {
        if (tag.name !== "img") continue;
        expect({ page, width: Number(tag.attributes.width) > 0, height: Number(tag.attributes.height) > 0 }).toEqual({
          page,
          width: true,
          height: true,
        });
      }
    }
  });

  test("no script blocks rendering, except the small color mode script that prevents a flash", async () => {
    for (const page of pages) {
      for (const tag of await tagsOf(await Bun.file(join(publicDir, page)).text())) {
        if (tag.name !== "script" || tag.attributes.src === undefined) continue;
        const deferred = tag.attributes.type === "module" || "async" in tag.attributes || "defer" in tag.attributes;
        if (deferred || !tag.inHead) continue;
        expect(tag.attributes.src).toMatch(/\/color-mode\.[0-9a-f]+\.js$/);
        expect(Bun.file(join(publicDir, tag.attributes.src)).size).toBeLessThan(1024);
      }
    }
  });

  test(`each page's HTML, CSS and JS stays under ${String(PAGE_BUDGET / 1024)} kB gzipped`, async () => {
    const weights: Record<string, number> = {};
    for (const page of pages) {
      const html = await Bun.file(join(publicDir, page)).bytes();
      let total = Bun.gzipSync(html).byteLength;
      for (const tag of await tagsOf(new TextDecoder().decode(html))) {
        const stylesheet = tag.name === "link" && tag.attributes.rel === "stylesheet";
        const url = stylesheet ? tag.attributes.href : tag.name === "script" ? tag.attributes.src : undefined;
        const file = url === undefined ? null : fileOf(url);
        if (file !== null) total += Bun.gzipSync(await Bun.file(file).bytes()).byteLength;
      }
      weights[page] = total;
    }
    const heavy = Object.entries(weights).filter(([, total]) => total > PAGE_BUDGET);
    expect(heavy).toEqual([]);
    const plain = Object.entries(weights).filter(([page]) => !page.includes("search/"));
    expect(plain.filter(([, total]) => total > PLAIN_PAGE_BUDGET)).toEqual([]);
  });

  test("the sitemap lists every page but the 404 and error pages, with absolute addresses", async () => {
    const sitemap = await Bun.file(join(publicDir, "sitemap.xml")).text();
    expect(sitemap).toContain("<loc>https://magazine.example.com/fr/articles/kiln</loc>");
    expect(sitemap).not.toContain("404");
    expect(sitemap).not.toContain("/oops");
  });
});
