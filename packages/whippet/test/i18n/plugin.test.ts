/**
 * The plugin with `i18n` (decisions 0290 to 0299): pages under every locale, the `prefix` strategy's redirect of
 * `/`, 404 and error pages in the request's locale, `render()` in a hand-written route, and the startup checks.
 */
import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { whippet } from "../../src/elysia";
import Hello from "./fixtures/app/views/Hello.whip";

const SECRET = "test-only-secret-of-at-least-32-bytes";

function temp(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "whippet-i18n-app-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

const ROOT = join(import.meta.dir, "fixtures");

function appWith(strategy: "prefix" | "prefix_except_default", detect = false) {
  return new Elysia()
    .use(
      whippet({
        secret: SECRET,
        root: ROOT,
        pages: "app/pages",
        production: true,
        onError: () => undefined,
        site: { url: "https://example.com" },
        i18n: { locales: ["en", "de"], defaultLocale: "en", strategy, detect },
      }),
    )
    .get("/hello", ({ render }) => render(Hello, {}));
}

async function get(app: { handle(request: Request): Promise<Response> }, path: string, headers = {}) {
  const response = await app.handle(new Request(`http://localhost${path}`, { headers }));
  return { status: response.status, location: response.headers.get("location"), body: await response.text() };
}

describe("the prefix strategy", () => {
  test("/ redirects to the default locale, or the visitor's with detect", async () => {
    const app = appWith("prefix");
    expect(await get(app, "/", { "accept-language": "de" })).toMatchObject({ status: 302, location: "/en" });
    const detecting = appWith("prefix", true);
    expect(await get(detecting, "/", { "accept-language": "de" })).toMatchObject({ status: 302, location: "/de" });
  });

  test("every page lives under its locale, and only there", async () => {
    const app = appWith("prefix");
    const german = await get(app, "/de");
    expect(german.body).toContain('<html lang="de"><head><title>Seite</title>');
    expect(german.body).toContain("<h1>Hallo &lt;Ada&gt;</h1>");
    expect(german.body).toContain('<link rel="alternate" hreflang="x-default" href="https://example.com/en">');
    expect((await get(app, "/en/docs/intro")).body).toContain("<p>en: intro</p>");
    expect((await get(app, "/docs/intro")).status).toBe(404);
  });
});

describe("prefix_except_default", () => {
  test("a 404 below a locale finds the nearest 404 page and renders it in that locale", async () => {
    const app = appWith("prefix_except_default");
    const response = await get(app, "/de/docs/a/b");
    expect(response.status).toBe(404);
    expect(response.body).toContain('<html lang="de">');
    expect(response.body).toContain("<h1>Nicht gefunden</h1>");
  });

  test("an error page renders in the request's locale, falling back to the default's messages", async () => {
    const app = appWith("prefix_except_default");
    const response = await get(app, "/de/fail");
    expect(response.status).toBe(500);
    expect(response.body).toContain("<h1>Oops 500</h1>");
    expect(response.body).toContain('<html lang="de">');
  });

  test("render() in a hand-written route uses the locale of the page that linked to it", async () => {
    const app = appWith("prefix_except_default");
    expect((await get(app, "/hello", { referer: "http://localhost/de" })).body).toBe("<p>Hallo you</p>");
    expect((await get(app, "/hello")).body).toBe("<p>Hello you</p>");
  });
});

describe("pages that exist in some languages only (decision 0922)", () => {
  test("about.de.md is the German text of about.md, with alternates to both", async () => {
    const app = appWith("prefix_except_default");
    const english = await get(app, "/about");
    expect(english.body).toContain('<h1 id="about-us">About us</h1>');
    expect(english.body).toContain('<link rel="alternate" hreflang="de" href="https://example.com/de/about">');
    const german = await get(app, "/de/about");
    expect(german.body).toContain('<html lang="de">');
    expect(german.body).toContain("<title>Über uns</title>");
    // The variant is no page of its own.
    expect((await get(app, "/about.de")).status).toBe(404);
  });

  test("imprint.en.md exists in English only: a 404 in German, and no alternate to it", async () => {
    const app = appWith("prefix_except_default");
    const english = await get(app, "/imprint");
    expect(english.status).toBe(200);
    expect(english.body).toContain('hreflang="en"');
    expect(english.body).toContain('hreflang="x-default"');
    expect(english.body).not.toContain('hreflang="de"');
    const german = await app.handle(
      new Request("http://localhost/de/imprint", { headers: { "x-whippet-prerender": "1" } }),
    );
    expect(german.status).toBe(404);
    // The prerender pass skips it instead of failing.
    expect(german.headers.get("x-whippet-missing-locale")).toBe("1");
    // A visitor's 404 does not carry the build's header.
    expect(
      (await app.handle(new Request("http://localhost/de/imprint"))).headers.get("x-whippet-missing-locale"),
    ).toBeNull();
  });

  test("a locales load limits a page to its languages, ignoring codes the site does not have", async () => {
    const app = appWith("prefix_except_default");
    expect((await get(app, "/de/stories/local")).status).toBe(404);
    const local = await get(app, "/stories/local");
    expect(local.body).toContain("<p>story local</p>");
    expect(local.body).not.toContain('hreflang="de"');
    const shared = await get(app, "/de/stories/shared");
    expect(shared.status).toBe(200);
    expect(shared.body).toContain('hreflang="en"');
    expect(shared.body).toContain('hreflang="de"');
    expect(shared.body).not.toContain('hreflang="xx"');
  });

  test("the sitemap lists a Markdown page in its languages only", async () => {
    const body = (await get(appWith("prefix_except_default"), "/sitemap.xml")).body;
    expect(body).toContain("<loc>https://example.com/de/about</loc>");
    expect(body).toContain("<loc>https://example.com/imprint</loc>");
    expect(body).not.toContain("<loc>https://example.com/de/imprint</loc>");
  });

  test("two texts of one language stop the server", () => {
    const root = temp({ "app/pages/about.md": "# A\n", "app/pages/about.en.md": "# B\n" });
    expect(() =>
      whippet({ secret: SECRET, root, pages: "app/pages", i18n: { locales: ["en", "de"], defaultLocale: "en" } }),
    ).toThrow('is the "en" text of the same page as');
  });
});

describe("startup", () => {
  test("a page folder named like a locale stops the server", () => {
    const root = temp({ "app/pages/de/index.whip": "p x\n" });
    expect(() =>
      whippet({ secret: SECRET, root, pages: "app/pages", i18n: { locales: ["en", "de"], defaultLocale: "en" } }),
    ).toThrow('starts with the locale "de"');
  });

  test("an invalid option stops the server", () => {
    expect(() => whippet({ secret: SECRET, i18n: { locales: ["en"], defaultLocale: "de" } })).toThrow(
      "must be one of the locales",
    );
  });
});
