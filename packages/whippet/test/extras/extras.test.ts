/**
 * Fonts, icons, color mode, Open Graph images and robots.txt through the Elysia plugin (decisions 0460 to 0468), on
 * the fixture project in `test/extras/fixture`.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { whippet, type WhippetOptions } from "../../src/elysia";
import { extrasFiles, writeExtrasFiles } from "../../src/extras";
import { configureOg } from "../../src/og/serve";
import type { Context } from "../../src/index";

const SECRET = "x".repeat(32);
const ROOT = join(import.meta.dir, "fixture");
const OG_FONT = join(import.meta.dir, "../../../../examples/site/app/og/inter-bold.ttf");
// A Latin-1 subset of DejaVu Sans: it has the accents the ASCII subset of Inter lacks.
const OG_FALLBACK = join(import.meta.dir, "../../../../examples/magazine/app/og/dejavu-sans-bold.ttf");
// These tests read no Context field. The assertion keeps them type-checking whatever fields an application adds.
const emptyContext = (): Context => Object.create(null) as Context;

function app(overrides: Partial<WhippetOptions> = {}) {
  return new Elysia().use(
    whippet({
      secret: SECRET,
      context: emptyContext,
      identity: () => "guest",
      production: false,
      root: ROOT,
      pages: "app/pages",
      ...overrides,
    }),
  );
}

interface Target {
  handle(request: Request): Promise<Response>;
}

async function call(target: Target, path: string) {
  const response = await target.handle(new Request(`http://localhost${path}`));
  return { status: response.status, headers: response.headers, body: new Uint8Array(await response.arrayBuffer()) };
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

afterAll(() => {
  configureOg(undefined, { root: ROOT, path: "/_whippet" });
  rmSync(join(ROOT, ".whippet"), { recursive: true, force: true });
});

describe("icons", () => {
  test("Icon inlines the SVG, hidden from screen readers unless it has a label", async () => {
    const page = text((await call(app(), "/")).body);
    expect(page).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24"');
    expect(page).toContain('focusable="false" aria-hidden="true">');
    expect(page).toContain('width="20" height="20"');
    expect(page).toContain('role="img" aria-label="Settings" class="icon">');
    expect(page).toContain('stroke="currentColor"');
    // No script reaches the browser for icons.
    expect(page).not.toContain("<script");
  });
});

describe("color mode", () => {
  const site = app({ colorMode: { attribute: "data-theme", storageKey: "theme", default: "dark" } });

  test("every page links the blocking script with its settings", async () => {
    const page = text((await call(site, "/plain")).body);
    const match =
      /<script src="(\/_whippet\/color-mode\.[a-f0-9]{16}\.js)" data-w-color-mode data-w-color-key="theme" data-w-color-attribute="data-theme" data-w-color-default="dark"><\/script>/.exec(
        page,
      );
    expect(match).not.toBeNull();
    const script = await call(site, match?.[1] ?? "");
    expect(script.status).toBe(200);
    expect(script.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(script.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(text(script.body)).toContain("prefers-color-scheme: dark");
    expect((await call(site, "/_whippet/color-mode.0000000000000000.js")).status).toBe(404);
  });

  test("a bad option stops startup", () => {
    // @ts-expect-error -- a plain JavaScript config may pass any value.
    expect(() => app({ colorMode: { attribute: "style" } })).toThrow("whippet: colorMode.attribute: is unknown");
    expect(() => app({ colorMode: { storageKey: 'a"b' } })).toThrow("colorMode.storageKey");
  });
});

describe("fonts", () => {
  test("local files are served with a stylesheet, a preload and fallback metrics", async () => {
    const site = app({ fonts: { families: [{ name: "Test Sans", source: "local" }] } });
    const page = text((await call(site, "/plain")).body);
    const preload =
      /<link rel="preload" href="(\/_whippet\/assets\/test-sans-400-normal\.[a-f0-9]{16}\.woff2)" as="font" type="font\/woff2" crossorigin>/.exec(
        page,
      );
    expect(preload).not.toBeNull();
    const sheet = /<link rel="stylesheet" href="(\/_whippet\/fonts\/[a-f0-9]{16}\.css)">/.exec(page)?.[1] ?? "";
    const css = text((await call(site, sheet)).body);
    expect(css).toContain('@font-face{font-family:"Test Sans";font-style:normal;font-weight:400;font-display:swap;');
    expect(css).toContain('@font-face{font-family:"Test Sans Fallback";src:local("Arial");size-adjust:');
    expect(css).toContain(':root{--font-test-sans:"Test Sans", "Test Sans Fallback", sans-serif}');
    const font = await call(site, preload?.[1] ?? "");
    expect(font.status).toBe(200);
    expect(font.headers.get("content-type")).toBe("font/woff2");
  });

  test("Google Fonts are downloaded once into the cache and served by the site", async () => {
    const woff2 = await Bun.file(join(ROOT, "app/fonts/test-sans-400.woff2")).bytes();
    const requests: string[] = [];
    const fake = (url: string): Promise<Response> => {
      requests.push(url);
      if (url.startsWith("https://fonts.googleapis.com/")) {
        return Promise.resolve(
          new Response(
            "/* latin */\n@font-face {\n  font-family: 'Inter';\n  font-style: normal;\n  font-weight: 400;\n" +
              "  font-display: swap;\n  src: url(https://fonts.gstatic.com/s/inter/a.woff2) format('woff2');\n" +
              "  unicode-range: U+0000-00FF;\n}\n/* cyrillic */\n@font-face {\n  font-style: normal;\n  font-weight: 400;\n" +
              "  src: url(https://fonts.gstatic.com/s/inter/b.woff2) format('woff2');\n}\n",
          ),
        );
      }
      return Promise.resolve(new Response(woff2));
    };
    const { createFonts } = await import("../../src/fonts/serve");
    const fonts = createFonts(
      { families: [{ name: "Inter", source: "google", subsets: ["latin"] }] },
      { root: ROOT, production: false, path: "/_whippet", fetch: fake },
    );
    const head = (await fonts?.head()) ?? "";
    expect(head).toContain("inter-latin-400-normal.");
    expect(requests).toEqual([
      "https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,400&display=swap",
      "https://fonts.gstatic.com/s/inter/a.woff2",
    ]);
    // A second plugin finds everything in the cache: no request at all.
    const again = createFonts(
      { families: [{ name: "Inter", source: "google", subsets: ["latin"] }] },
      { root: ROOT, production: false, path: "/_whippet", fetch: fake },
    );
    expect(await again?.head()).toBe(head);
    expect(requests).toHaveLength(2);
  });

  test("a download that fails leaves the page in its fallback fonts", async () => {
    const warnings: string[] = [];
    const { createFonts } = await import("../../src/fonts/serve");
    const fonts = createFonts(
      { families: [{ name: "Missing Family", source: "google" }] },
      {
        root: mkdtempSync(join(tmpdir(), "whippet-fonts-")),
        production: false,
        path: "/_whippet",
        fetch: () => Promise.resolve(new Response("", { status: 400 })),
        warn: (message) => warnings.push(message),
      },
    );
    expect(await fonts?.head()).toBe("");
    expect(warnings[0]).toContain('Google Fonts has no "Missing Family"');
    expect(await fonts?.serve(new Request("http://localhost/_whippet/fonts/0000000000000000.css"))).toBeNull();
  });
});

describe("Open Graph images", () => {
  // Created per test: the last plugin created decides the og settings, as for content collections.
  const ogSite = () =>
    app({
      site: { url: "https://example.com" },
      og: { template: "app/og/Card.whip", fonts: [OG_FONT] },
    });

  test("a page that loads og links a generated 1200 × 630 PNG", async () => {
    const site = ogSite();
    const page = text((await call(site, "/")).body);
    const url = /<meta property="og:image" content="https:\/\/example\.com(\/_whippet\/og\/[a-f0-9]{16}\.png)">/.exec(
      page,
    )?.[1];
    expect(url).toBeDefined();
    expect(page).toContain('<meta name="twitter:card" content="summary_large_image">');
    const image = await call(site, url ?? "");
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
    const view = new DataView(image.body.buffer);
    // The PNG signature, then the IHDR chunk's width and height.
    expect(view.getUint32(0)).toBe(0x89504e47);
    expect(view.getUint32(16)).toBe(1200);
    expect(view.getUint32(20)).toBe(630);
    // Served again from storage, the same bytes.
    expect((await call(site, url ?? "")).body).toEqual(image.body);
    expect(await extrasFiles(false)).toContain(url ?? "");
  });

  test("pages without og keep their head, and unknown hashes are not found", async () => {
    const site = ogSite();
    const page = text((await call(site, "/plain")).body);
    expect(page).not.toContain("og:image");
    expect((await call(site, "/_whippet/og/0123456789abcdef.png")).status).toBe(404);
    expect((await call(site, "/_whippet/og/nothex.png")).status).toBe(404);
  });

  test("prerendering writes every image a page handed out", async () => {
    const site = ogSite();
    const dir = mkdtempSync(join(tmpdir(), "whippet-og-"));
    await call(site, "/");
    const written = await writeExtrasFiles((request) => site.handle(request), dir, true);
    expect(written).toBeGreaterThan(0);
    const [url] = await extrasFiles(false);
    expect(existsSync(join(dir, ...(url ?? "").split("/").filter(Boolean)))).toBe(true);
    // Files already there are kept.
    expect(await writeExtrasFiles((request) => site.handle(request), dir, false)).toBe(0);
    rmSync(dir, { recursive: true, force: true });
  });

  test("text a font cannot draw is a warning naming the characters, once per image (decision 0923)", async () => {
    const records: { level: string; message: string }[] = [];
    const logging = {
      channels: {
        memory: {
          driver: "custom" as const,
          write: (record: { level: string; message: string }) => void records.push(record),
        },
      },
    };
    const site = app({
      site: { url: "https://example.com" },
      og: { template: "app/og/Card.whip", fonts: [OG_FONT] },
      logging,
    });
    await call(site, "/accents");
    await call(site, "/accents");
    const warnings = records.filter((record) => record.level === "warn").map((record) => record.message);
    expect(warnings).toEqual([
      'og: /accents: no font in og.fonts has "é" (U+00E9), "Ü" (U+00DC), so the image draws a box instead. ' +
        "Add a font that has them to og.fonts; later fonts fill in for characters the first lacks.",
    ]);
    // A fallback font that has them silences it.
    records.length = 0;
    const fallback = app({
      site: { url: "https://example.com" },
      og: { template: "app/og/Card.whip", fonts: [OG_FONT, OG_FALLBACK] },
      logging,
    });
    await call(fallback, "/accents");
    expect(records.filter((record) => record.level === "warn")).toEqual([]);
  });

  test("bad options stop startup", () => {
    expect(() => app({ og: { template: "app/og/Card.svg", fonts: [OG_FONT] } })).toThrow("whippet: og.template");
    expect(() => app({ og: { template: "app/og/Card.whip", fonts: [] } })).toThrow("whippet: og.fonts");
    expect(() => app({ og: { template: "app/og/Card.whip", fonts: ["x.woff2"] } })).toThrow("is not a .ttf");
  });
});

describe("robots.txt", () => {
  test("production allows crawlers and points at the sitemap", async () => {
    const site = app({ production: true, site: { url: "https://example.com", robots: true } });
    const answer = await call(site, "/robots.txt");
    expect(answer.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(text(answer.body)).toBe("User-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap.xml\n");
    expect(answer.headers.get("x-robots-tag")).toBeNull();
  });

  test("outside production nothing is indexed", async () => {
    const site = app({
      site: { url: "https://example.com", robots: { rules: [{ userAgent: "*", disallow: ["/a"] }] } },
    });
    const answer = await call(site, "/robots.txt");
    expect(text(answer.body)).toBe("User-agent: *\nDisallow: /\n");
    expect((await call(site, "/plain")).headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  test("without the option there is no route", async () => {
    expect((await call(app(), "/robots.txt")).status).toBe(404);
  });
});
