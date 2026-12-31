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
