/**
 * The pure parts of decisions 0210 to 0216: the `api` scan, middleware listing, `error.whip` and `_middleware.ts`
 * in the pages scan, head tags, `site.url`, the sitemap and the error props.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { isApiPath, routeModuleFiles, scanApi } from "../../src/router/api-scan";
import { defineRoute, jsonError } from "../../src/router/api-route";
import { errorProps, GENERIC_MESSAGE } from "../../src/router/error-page";
import { apiFallbacks } from "../../src/router/file-routes";
import { isModuleName, listMiddleware, withHeaders } from "../../src/router/middleware";
import { pageInfo, type PageInfo } from "../../src/router/page-info";
import { errorPageFor, scanPages } from "../../src/router/scan";
import { graphLocale, headTags } from "../../src/router/seo";
import { checkSiteUrl, siteUrl } from "../../src/router/site";
import {
  listedRoutes,
  sitemapHandler,
  sitemapPaths,
  sitemapResponder,
  sitemapXml,
  writeSitemap,
} from "../../src/router/sitemap";
import { t } from "elysia";

const ROOT = join(import.meta.dir, "fixtures-api");
const rel = (file: string) => relative(ROOT, file).replaceAll("\\", "/");

function temp(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "whippet-routes-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

describe("scanApi", () => {
  const table = scanApi(join(ROOT, "app/api"));

  test("maps files to paths under /api, in route order, skipping _ files", () => {
    expect(table.routes.map((route) => [route.path, rel(route.file)])).toEqual([
      ["/api/badguard/x", "app/api/badguard/x.ts"],
      ["/api/boom", "app/api/boom.ts"],
      ["/api/broken", "app/api/broken.ts"],
      ["/api/echo", "app/api/echo.ts"],
      ["/api/empty", "app/api/empty.ts"],
      ["/api/files/*", "app/api/files/[...path].ts"],
      ["/api/health", "app/api/health.ts"],
      ["/api/hidden/x", "app/api/hidden/x.ts"],
      ["/api/secure/data", "app/api/secure/data.ts"],
      ["/api/users", "app/api/users/index.ts"],
      ["/api/users/:id", "app/api/users/[id].ts"],
    ]);
  });

  test("collects _middleware.ts above each route and the catch-all name", () => {
    const secure = table.routes.find((route) => route.path === "/api/secure/data");
    expect(secure?.middleware.map(rel)).toEqual(["app/api/secure/_middleware.ts"]);
    expect(table.routes.find((route) => route.path === "/api/files/*")?.rest).toBe("path");
  });

  test("refuses a directory not named api, bad names, a catch-all directory and duplicates", () => {
    const cases: [Record<string, string>, string, string][] = [
      [{ "routes/x.ts": "" }, "routes", 'must be named "api"'],
      [{ "api/a b.ts": "" }, "api", "can only contain"],
      [{ "api/[...rest]/x.ts": "" }, "api", "must be a file"],
      [{ "api/[id].ts": "", "api/[slug].ts": "" }, "api", "same route"],
      [{ "api/x.ts": "", "api/x/index.ts": "" }, "api", "same route"],
    ];
    for (const [files, dir, message] of cases) {
      const root = temp(files);
      try {
        expect(() => scanApi(join(root, dir))).toThrow(message);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  test("isApiPath covers /api and below only", () => {
    expect(isApiPath("/api")).toBe(true);
    expect(isApiPath("/api/x")).toBe(true);
    expect(isApiPath("/apis")).toBe(false);
  });

  test("apiFallbacks skips paths a route already has", () => {
    expect(apiFallbacks(table)).toEqual(["/api", "/api/*"]);
    expect(apiFallbacks({ dir: "", routes: [{ path: "/api", file: "", rest: null, middleware: [] }] })).toEqual([
      "/api/*",
    ]);
  });

  test("routeModuleFiles lists the modules whippet build bundles", () => {
    expect(routeModuleFiles(ROOT)).toEqual([
      "app/api/badguard/_middleware.ts",
      "app/api/badguard/x.ts",
      "app/api/boom.ts",
      "app/api/broken.ts",
      "app/api/echo.ts",
      "app/api/empty.ts",
      "app/api/files/[...path].ts",
      "app/api/health.ts",
      "app/api/hidden/_middleware.ts",
      "app/api/hidden/x.ts",
      "app/api/secure/_middleware.ts",
      "app/api/secure/data.ts",
      "app/api/users/[id].ts",
      "app/api/users/index.ts",
      "app/middleware/01-order.ts",
      "app/middleware/02-cookie.ts",
      "app/pages/admin/_middleware.ts",
    ]);
    expect(routeModuleFiles(join(ROOT, "missing"))).toEqual([]);
  });
});

describe("middleware files", () => {
  test("global middleware is sorted by file name; _ files, tests and declarations are not middleware", () => {
    expect(listMiddleware(join(ROOT, "app/middleware")).map(rel)).toEqual([
      "app/middleware/01-order.ts",
      "app/middleware/02-cookie.ts",
    ]);
    for (const name of ["_x.ts", ".x.ts", "x.d.ts", "x.test.ts", "x.spec.ts", "x.js", "x.whip"]) {
      expect(isModuleName(name)).toBe(false);
    }
    expect(isModuleName("x.ts")).toBe(true);
  });

  test("withHeaders keeps the response's own headers and appends cookies", () => {
    const headers = new Headers({ "x-a": "middleware", "x-b": "middleware" });
    headers.append("set-cookie", "a=1");
    const response = withHeaders(new Response("ok", { headers: { "x-a": "route" } }), headers);
    expect(response.headers.get("x-a")).toBe("route");
    expect(response.headers.get("x-b")).toBe("middleware");
    expect(response.headers.getSetCookie()).toEqual(["a=1"]);
    const same = new Response("ok");
    expect(withHeaders(same, new Headers())).toBe(same);
  });
});

describe("pages scan additions", () => {
  const table = scanPages(join(ROOT, "app/pages"));

  test("error.whip is not a route but the error page of its directory", () => {
    expect(table.pages.some((page) => page.path === "/error")).toBe(false);
    expect(errorPageFor(table, "/admin/boom")?.file).toBe(join(ROOT, "app/pages/error.whip"));
    expect(table.errors.get("")?.layouts.map(rel)).toEqual(["app/pages/_layout.whip"]);
  });

  test("_middleware.ts applies to the pages below it", () => {
    const admin = table.pages.find((page) => page.path === "/admin");
    expect(admin?.middleware.map(rel)).toEqual(["app/pages/admin/_middleware.ts"]);
    expect(table.pages.find((page) => page.path === "/plain")?.middleware).toEqual([]);
  });

  test("a pages directory without error.whip has none", () => {
    expect(errorPageFor({ ...table, errors: new Map() }, "/")).toBeNull();
  });
});

const page = (overrides: Partial<PageInfo>): PageInfo => ({
  title: null,
  path: "/",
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
  ...overrides,
});

describe("headTags", () => {
  test("nothing without a description, an image or a canonical URL", () => {
    expect(headTags(page({ title: "Only a title" }))).toBe("");
  });

  test("a description alone gives the meta tag and Open Graph text", () => {
    expect(headTags(page({ title: "T", description: "D <b>" }))).toBe(
      '<meta name="description" content="D &lt;b&gt;">' +
        '<meta property="og:title" content="T"><meta property="og:description" content="D &lt;b&gt;">' +
        '<meta property="og:type" content="website"><meta name="twitter:card" content="summary">',
    );
  });

  test("images are made absolute against the page URL; other schemes and relative ones without it are dropped", () => {
    const withUrl = headTags(page({ image: "/a.png", url: "https://example.com/x" }));
    expect(withUrl).toContain('<link rel="canonical" href="https://example.com/x">');
    expect(withUrl).toContain('<meta property="og:image" content="https://example.com/a.png">');
    expect(headTags(page({ image: "/a.png" }))).toBe("");
    expect(headTags(page({ image: "javascript:alert(1)", url: "https://example.com/" }))).not.toContain("og:image");
  });

  test("an og load with type article gives og:type and the article tags (decision 0924)", () => {
    const og = {
      type: "article",
      publishedTime: new Date("2026-10-12T00:00:00Z"),
      modifiedTime: "2026-10-14",
      author: ["Ines Vautrin", 7],
      tags: ["craft", "history"],
    };
    const info = pageInfo({ frontmatter: {}, headings: [] }, { og, title: "Kiln" }, "/kiln", "https://example.com");
    expect(info.type).toBe("article");
    expect(headTags(info)).toContain(
      '<meta property="og:type" content="article">' +
        '<meta property="article:published_time" content="2026-10-12T00:00:00.000Z">' +
        '<meta property="article:modified_time" content="2026-10-14T00:00:00.000Z">' +
        '<meta property="article:author" content="Ines Vautrin">' +
        '<meta property="article:tag" content="craft"><meta property="article:tag" content="history">' +
        '<meta name="twitter:card" content="summary">',
    );
    // Frontmatter works the same; another type has no article tags; a value that is no type is ignored.
    const profile = pageInfo({ frontmatter: { og: { type: "profile", tags: ["x"] } }, headings: [] }, undefined, "/");
    expect([profile.type, profile.article]).toEqual(["profile", null]);
    expect(pageInfo({ frontmatter: {}, headings: [] }, { og: { type: "<script>" } }, "/").type).toBe("website");
    expect(pageInfo({ frontmatter: {}, headings: [] }, { og: true }, "/").type).toBe("website");
  });

  test("og:locale is language_REGION, with the likely region of a bare language (decision 0924)", () => {
    expect(["fr", "en", "de", "pt-BR", "zh-Hant", "sr-Latn"].map(graphLocale)).toEqual([
      "fr_FR",
      "en_US",
      "de_DE",
      "pt_BR",
      "zh_TW",
      "sr_RS",
    ]);
    expect(headTags(page({ description: "D", locale: "fr" }))).toContain('<meta property="og:locale" content="fr_FR">');
  });
});

describe("site and sitemap", () => {
  test("checkSiteUrl normalises and refuses what is not an http(s) origin", () => {
    expect(checkSiteUrl("https://example.com/")).toBe("https://example.com");
    expect(checkSiteUrl("http://example.com/docs/")).toBe("http://example.com/docs");
    for (const bad of ["example.com", "ftp://example.com", "https://example.com/?a=1", "https://u:p@example.com"]) {
      expect(() => checkSiteUrl(bad)).toThrow("must be an http(s) URL");
    }
    expect(siteUrl("https://example.com/", "about")).toBe("https://example.com/about");
  });

  test("sitemapXml escapes every URL", () => {
    expect(sitemapXml("https://example.com", ["/a&b"])).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        "<url><loc>https://example.com/a&amp;b</loc></url>\n</urlset>\n",
    );
  });

  test("sitemapPaths lists static pages and listed routes once, without excluded ones", () => {
    const table = scanPages(join(ROOT, "app/pages"));
    expect(sitemapPaths(table, ["/users/1", "/about"], ["/admin*", "/boom"])).toEqual([
      "/",
      "/about",
      "/plain",
      "/users/1",
    ]);
    expect(sitemapPaths(null, ["/x"], [])).toEqual(["/x"]);
  });

  test("listedRoutes reads prerender.routes as an array or a function", async () => {
    expect(await listedRoutes(true)).toEqual([]);
    expect(await listedRoutes({ routes: ["/a"] })).toEqual(["/a"]);
    expect(await listedRoutes({ routes: () => Promise.resolve(["/b"]) })).toEqual(["/b"]);
    expect(await listedRoutes({})).toEqual([]);
  });

  test("sitemapHandler needs pages, site.url and a sitemap that is not turned off", () => {
    const table = scanPages(join(ROOT, "app/pages"));
    expect(sitemapHandler(null, { url: "https://example.com" }, undefined)).toBeNull();
    expect(sitemapHandler(table, undefined, undefined)).toBeNull();
    expect(sitemapHandler(table, { url: "https://example.com", sitemap: false }, undefined)).toBeNull();
    expect(sitemapHandler(table, { url: "https://example.com" }, undefined)).toBeFunction();
  });

  test("a failed sitemap is computed again on the next request", async () => {
    let calls = 0;
    const serve = sitemapResponder("https://example.com", () => {
      calls += 1;
      return calls === 1 ? Promise.reject(new Error("first")) : Promise.resolve(["/"]);
    });
    await expect(serve()).rejects.toThrow("first");
    expect(await (await serve()).text()).toContain("<loc>https://example.com/</loc>");
    await serve();
    expect(calls).toBe(2);
  });

  test("writeSitemap writes the prerendered paths unless turned off or already shipped", async () => {
    const dir = temp({});
    try {
      const config = { site: { url: "https://example.com", sitemap: { exclude: ["/secret"] } } };
      expect(await writeSitemap({}, dir, ["/"])).toBeNull();
      expect(await writeSitemap({ site: { url: "https://example.com", sitemap: false } }, dir, ["/"])).toBeNull();
      expect(await writeSitemap(config, dir, [])).toBeNull();
      const file = await writeSitemap(config, join(dir, "public"), ["/", "/secret", "/about"]);
      expect(file).toBe(join(dir, "public", "sitemap.xml"));
      const xml = readFileSync(join(dir, "public", "sitemap.xml"), "utf8");
      expect(xml).toContain("<loc>https://example.com/about</loc>");
      expect(xml).not.toContain("secret");
      expect(await writeSitemap(config, join(dir, "public"), ["/"])).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("helpers", () => {
  test("errorProps hides the message in production", () => {
    expect(errorProps(new TypeError("x"), "id", false)).toEqual({ status: 500, message: "TypeError: x", id: "id" });
    expect(errorProps("plain", "id", false).message).toBe("plain");
    expect(errorProps(new Error("secret"), "id", true).message).toBe(GENERIC_MESSAGE);
  });

  test("jsonError answers with the status in the body", async () => {
    const response = jsonError(418, "Teapot", { hint: 1 }, { "x-a": "1" });
    expect(response.status).toBe(418);
    expect(response.headers.get("x-a")).toBe("1");
    expect(await response.json()).toEqual({ status: 418, error: "Teapot", hint: 1 });
  });

  test("defineRoute keeps its schemas and handler", () => {
    const route = defineRoute({ params: t.Object({ id: t.Integer() }), handler: ({ params }) => params.id });
    expect(route.params).toBeDefined();
    expect(route.query).toBeUndefined();
    expect(Object.isFrozen(route)).toBe(true);
  });
});
