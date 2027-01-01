/**
 * The pure parts of decisions 0290 to 0299: the `i18n` option, locale paths, `Accept-Language`, ICU-lite messages,
 * catalogs, and the request rules (detect redirect, the cookie of a switch, the locale of an action).
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkI18n, i18nOf, type I18nConfig } from "../../src/i18n/config";
import { withLocale } from "../../src/i18n/context";
import { formatParts, parseMessage } from "../../src/i18n/format";
import { locale, localePath, locales, t, translate } from "../../src/i18n/index";
import { catalogFile, catalogLoader, flattenCatalog, localeFiles } from "../../src/i18n/messages";
import { isCrawler, negotiateLocale } from "../../src/i18n/negotiate";
import {
  createI18n,
  localeChoice,
  redirectToLocale,
  refererLocale,
  rememberedLocale,
  rootRedirect,
} from "../../src/i18n/request";
import {
  alternatesOf,
  checkNoLocaleDirectory,
  localizePath,
  localizedRoutes,
  splitLocale,
} from "../../src/i18n/routing";
import { headTags } from "../../src/router/seo";
import { planPrerender } from "../../src/prerender/run";
import { sitemapPaths, sitemapXml, writeSitemap } from "../../src/router/sitemap";

const CONFIG = checkI18n({ locales: ["en", "de"], defaultLocale: "en" });
const PREFIX = checkI18n({ locales: ["en", "de"], defaultLocale: "en", strategy: "prefix" });
const DETECT: I18nConfig = { ...CONFIG, detect: true };

function temp(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "whippet-i18n-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

const format = (source: string, params = {}, at = "en") => formatParts(parseMessage(source), params, at);

describe("the i18n option", () => {
  test("fills in its defaults", () => {
    expect(CONFIG).toEqual({
      locales: ["en", "de"],
      defaultLocale: "en",
      strategy: "prefix_except_default",
      messages: "app/locales",
      detect: false,
    });
  });

  test.each([
    [{ locales: [], defaultLocale: "en" }, "needs at least one locale"],
    [{ locales: ["EN"], defaultLocale: "EN" }, "is not a locale tag"],
    [{ locales: ["en", "de", "en"], defaultLocale: "en" }, "listed twice"],
    [{ locales: ["en"], defaultLocale: "fr" }, "must be one of the locales"],
    [{ locales: ["en"], defaultLocale: "en", strategy: "suffix" }, "`strategy` must be"],
  ])("refuses %j", (options, message) => {
    // The invalid strategy is the point of the last case.
    expect(() => checkI18n(options as Parameters<typeof checkI18n>[0])).toThrow(message);
  });

  test("is read from a config that was not checked yet", () => {
    expect(i18nOf({ secret: "x" })).toBeNull();
    expect(i18nOf(null)).toBeNull();
    expect(i18nOf({ i18n: { locales: ["en"], defaultLocale: "en", detect: true } })?.detect).toBe(true);
    expect(() => i18nOf({ i18n: "en" })).toThrow("must be an object");
    expect(() => i18nOf({ i18n: { locales: "en", defaultLocale: "en" } })).toThrow("array of locale tags");
    expect(() => i18nOf({ i18n: { locales: ["en"], defaultLocale: 1 } })).toThrow("must be a string");
  });
});

describe("locale paths", () => {
  test("a request path splits into its locale and page path", () => {
    expect(splitLocale("/de/about", CONFIG)).toEqual({ locale: "de", path: "/about", prefixed: true });
    expect(splitLocale("/de", CONFIG)).toEqual({ locale: "de", path: "/", prefixed: true });
    expect(splitLocale("/de/", CONFIG)).toEqual({ locale: "de", path: "/", prefixed: true });
    expect(splitLocale("/about", CONFIG)).toEqual({ locale: "en", path: "/about", prefixed: false });
    expect(splitLocale("/deutsch", CONFIG)).toEqual({ locale: "en", path: "/deutsch", prefixed: false });
  });

  test("a page path is localized, keeping its query and fragment", () => {
    expect(localizePath("/about", "de", CONFIG)).toBe("/de/about");
    expect(localizePath("/", "de", CONFIG)).toBe("/de");
    expect(localizePath("/de/about?x=1#top", "en", CONFIG)).toBe("/about?x=1#top");
    expect(localizePath("/about", "en", PREFIX)).toBe("/en/about");
    expect(localizePath("https://example.com/", "de", CONFIG)).toBe("https://example.com/");
    expect(localizePath("//cdn.example.com/x", "de", CONFIG)).toBe("//cdn.example.com/x");
    expect(() => localizePath("/", "fr", CONFIG)).toThrow('"fr" is not one of the locales');
  });

  test("every page is registered once per locale", () => {
    expect(localizedRoutes("/users/:id", CONFIG)).toEqual([
      ["en", "/users/:id"],
      ["de", "/de/users/:id"],
    ]);
    expect(localizedRoutes("/", PREFIX)).toEqual([
      ["en", "/en"],
      ["de", "/de"],
    ]);
  });

  test("alternates list every locale, then x-default", () => {
    expect(alternatesOf("/about", CONFIG, "https://example.com")).toEqual([
      { locale: "en", path: "/about", url: "https://example.com/about" },
      { locale: "de", path: "/de/about", url: "https://example.com/de/about" },
      { locale: "x-default", path: "/about", url: "https://example.com/about" },
    ]);
    expect(alternatesOf("/", PREFIX, null).map((alternate) => alternate.path)).toEqual(["/en", "/de", "/en"]);
  });

  test("a page folder named like a locale stops startup", () => {
    expect(() => {
      checkNoLocaleDirectory(["/", "/about"], CONFIG);
    }).not.toThrow();
    expect(() => {
      checkNoLocaleDirectory(["/de/about"], CONFIG);
    }).toThrow('starts with the locale "de"');
  });
});

describe("Accept-Language", () => {
  test.each([
    ["de", "de"],
    ["fr-CH, de;q=0.8, en;q=0.5", "de"],
    ["en;q=0.4, de;q=0.9", "de"],
    ["de-AT", "de"],
    ["DE", "de"],
    ["fr, *", null],
    ["de;q=0", null],
    ["en;q=0.5, de;q=0.5", "en"],
    ["de;q=nonsense", "de"],
    ["", null],
  ])("%j prefers %j", (header, expected) => {
    expect(negotiateLocale(header, ["en", "de"])).toBe(expected);
  });

  test("an exact region wins over the language alone", () => {
    expect(negotiateLocale("pt-BR", ["pt", "pt-BR"])).toBe("pt-BR");
    expect(negotiateLocale("pt", ["en", "pt-BR"])).toBe("pt-BR");
    expect(negotiateLocale(null, ["en"])).toBeNull();
  });

  test("crawlers are recognised", () => {
    expect(isCrawler("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe(true);
    expect(isCrawler("facebookexternalhit/1.1")).toBe(true);
    expect(isCrawler("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/140.0")).toBe(false);
    expect(isCrawler(null)).toBe(false);
  });
});

describe("ICU-lite messages", () => {
  test("interpolate, keeping a missing argument visible", () => {
    expect(format("Hello {name}!", { name: "Ada" })).toBe("Hello Ada!");
    expect(format("Hello {name}!")).toBe("Hello {name}!");
    expect(format("{n} items", { n: 12345 })).toBe("12,345 items");
    expect(format("{n} Artikel", { n: 12345 }, "de")).toBe("12.345 Artikel");
  });

  test("choose plural forms by the locale's rules, exact values first", () => {
    const source = "{count, plural, =0 {No items} one {# item} other {# items}}";
    expect(format(source, { count: 0 })).toBe("No items");
    expect(format(source, { count: 1 })).toBe("1 item");
    expect(format(source, { count: 1200 })).toBe("1,200 items");
    expect(format("{n, plural, one {# Seite} other {# Seiten}}", { n: 2 }, "de")).toBe("2 Seiten");
    expect(format("{n, plural, few {few} other {other}}", { n: 3 }, "pl")).toBe("few");
  });

  test("select by value, else other; # outside a plural is text", () => {
    const source = "{kind, select, admin {Admin} other {Member}} #1";
    expect(format(source, { kind: "admin" })).toBe("Admin #1");
    expect(format(source, { kind: "guest" })).toBe("Member #1");
  });

  test("nest arguments inside options", () => {
    const source = "{n, plural, one {{name} has # message} other {{name} has # messages}}";
    expect(format(source, { n: 2, name: "Ada" })).toBe("Ada has 2 messages");
  });

  test("quote with apostrophes as ICU does", () => {
    expect(format("It''s {name}", { name: "Ada" })).toBe("It's Ada");
    expect(format("Don't touch")).toBe("Don't touch");
    expect(format("Write '{name}' literally")).toBe("Write {name} literally");
    expect(format("{n, plural, other {'#' is #}}", { n: 3 })).toBe("# is 3");
    expect(format("open '{ to the end")).toBe("open { to the end");
  });

  test("leave # alone when it has no number", () => {
    expect(formatParts([{ kind: "number" }], {}, "en")).toBe("#");
  });

  test.each([
    ["{1x}", "is not an argument name"],
    ["{n, number}", 'is not "plural" or "select"'],
    ["{n, plural}", "needs options"],
    ["{n, plural, lots {x} other {y}}", "is not a plural option"],
    ["{n, plural, one {x}}", 'needs an "other" option'],
    ["{n, select, a x}", "needs a message in {...}"],
    ["{n, select, a {x", "is missing its closing }"],
    ["{n, select, {x} other {y}}", "expected an option"],
    ["{name", "ends inside {...}"],
    ["a } b", "unexpected }"],
  ])("refuse %j", (source, message) => {
    expect(() => parseMessage(source)).toThrow(message);
  });
});

describe("catalogs", () => {
  test("flatten nested keys and report a broken message with its key", () => {
    const catalog = flattenCatalog({ nav: { home: "Home", deep: { x: "{n}" } } }, "en.json");
    expect([...catalog.keys()]).toEqual(["nav.home", "nav.deep.x"]);
    expect(() => flattenCatalog({ a: "{oops" }, "en.json")).toThrow('en.json: "a": the message ends inside');
    expect(() => flattenCatalog({ "a.b": "x" }, "en.json")).toThrow('the key "a.b" may not');
    expect(() => flattenCatalog({ a: 1 }, "en.json")).toThrow('"a" must be an object of messages');
    expect(() => flattenCatalog([], "en.json")).toThrow("the catalog must be an object");
  });

  test("load .json and .ts catalogs once, and an empty one for a locale without a file", async () => {
    const dir = temp({
      "en.json": JSON.stringify({ hi: "Hi" }),
      "de.ts": 'export default { hi: "Hallo" };',
      "types.ts": "export {};",
    });
    expect(catalogFile(dir, "de")).toBe(join(dir, "de.ts"));
    expect(catalogFile(dir, "fr")).toBeNull();
    const load = catalogLoader(dir);
    expect(load("en")).toBe(load("en"));
    expect((await load("de")).has("hi")).toBe(true);
    expect((await load("fr")).size).toBe(0);
  });

  test("a failed load is retried", async () => {
    const dir = temp({ "en.json": JSON.stringify({ broken: "{" }) });
    const load = catalogLoader(dir);
    const first = load("en");
    await expect(first).rejects.toThrow("ends inside");
    const second = load("en");
    expect(second).not.toBe(first);
    await second.catch(() => undefined);
  });

  test("the build bundles the catalogs of app/locales, not helpers next to them", () => {
    const root = temp({
      "app/locales/en.json": "{}",
      "app/locales/pt-BR.ts": "export default {};",
      "app/locales/types.ts": "export {};",
      "app/locales/readme.md": "",
    });
    expect(localeFiles(root)).toEqual(["app/locales/en.json", "app/locales/pt-BR.ts"]);
    expect(localeFiles(temp({}))).toEqual([]);
  });
});

describe("t(), locale(), locales() and localePath()", () => {
  const en = flattenCatalog({ hi: "Hi {name}", only: "Only in English" }, "en.json");
  const de = flattenCatalog({ hi: "Hallo {name}" }, "de.json");
  const inGerman = <T>(fn: () => T): T => withLocale({ locale: "de", config: CONFIG, messages: de, fallback: en }, fn);

  test("translate in the current locale, fall back to the default, then to the key", () => {
    inGerman(() => {
      expect(t("hi", { name: "Ada" })).toBe("Hallo Ada");
      expect(translate("only")).toBe("Only in English");
      expect(t("missing.key")).toBe("missing.key");
      expect(locale()).toBe("de");
      expect(locales()).toEqual(["en", "de"]);
      expect(localePath("/about")).toBe("/de/about");
      expect(localePath("/de/about", "en")).toBe("/about");
    });
  });

  test("outside a request they say where to call them", () => {
    expect(() => t("hi")).toThrow("t() reads the locale of the request being answered");
    expect(() => localePath("/")).toThrow("localePath()");
  });
});

describe("request rules", () => {
  const request = (path: string, headers: Record<string, string> = {}) =>
    new Request(`http://localhost${path}`, { headers });

  test("the cookie names a known locale or nothing", () => {
    expect(rememberedLocale(request("/", { cookie: "a=1; whippet_locale=de" }), CONFIG)).toBe("de");
    expect(rememberedLocale(request("/", { cookie: "whippet_locale=fr" }), CONFIG)).toBeNull();
    expect(rememberedLocale(request("/"), CONFIG)).toBeNull();
  });

  test("/ redirects only with detect, never a crawler, and keeps the query", () => {
    const german = { "accept-language": "de" };
    expect(rootRedirect(request("/", german), CONFIG)).toBeNull();
    expect(rootRedirect(request("/?ref=x", german), DETECT)).toBe("/de?ref=x");
    expect(rootRedirect(request("/", { ...german, "user-agent": "Googlebot" }), DETECT)).toBeNull();
    expect(rootRedirect(request("/", { "accept-language": "en" }), DETECT)).toBeNull();
    expect(rootRedirect(request("/", { ...german, cookie: "whippet_locale=en" }), DETECT)).toBeNull();
    // Under `prefix`, `/` is never a page.
    expect(rootRedirect(request("/", german), PREFIX)).toBe("/en");
    expect(rootRedirect(request("/", german), { ...PREFIX, detect: true })).toBe("/de");
    const response = redirectToLocale("/de");
    expect(response.status).toBe(302);
    expect(response.headers.get("vary")).toBe("Accept-Language, Cookie");
  });

  test("a switch from another locale of the same site sets the cookie", () => {
    const fromEnglish = { referer: "http://localhost/about" };
    expect(localeChoice(request("/de/about", fromEnglish), "de", CONFIG)).toBeNull();
    expect(localeChoice(request("/de/about", fromEnglish), "de", DETECT)).toBe(
      "whippet_locale=de; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly",
    );
    expect(
      localeChoice(
        new Request("https://example.com/de", { headers: { referer: "https://example.com/" } }),
        "de",
        DETECT,
      ),
    ).toEndWith("; Secure");
    expect(localeChoice(request("/de/about", { referer: "https://search.example/" }), "de", DETECT)).toBeNull();
    expect(localeChoice(request("/de/x", { referer: "http://localhost/de/about" }), "de", DETECT)).toBeNull();
    expect(localeChoice(request("/de/x", { ...fromEnglish, cookie: "whippet_locale=de" }), "de", DETECT)).toBeNull();
    expect(localeChoice(request("/de/x"), "de", DETECT)).toBeNull();
  });

  test("an action is in the locale of the page it came from", () => {
    expect(refererLocale(request("/_whippet", { referer: "http://localhost/de/about" }), CONFIG)).toBe("de");
    expect(refererLocale(request("/_whippet", { referer: "http://localhost/about" }), CONFIG)).toBe("en");
    expect(refererLocale(request("/_whippet", { cookie: "whippet_locale=de" }), CONFIG)).toBe("de");
    expect(refererLocale(request("/_whippet", { referer: "http://localhost/about" }), PREFIX)).toBe("en");
    expect(refererLocale(request("/_whippet"), CONFIG)).toBe("en");
  });

  test("createI18n runs a function with both catalogs loaded", async () => {
    const root = temp({ "app/locales/en.json": JSON.stringify({ hi: "Hi" }) });
    const i18n = createI18n({ locales: ["en", "de"], defaultLocale: "en" }, root);
    expect(await i18n.run("de", () => Promise.resolve(`${locale()}: ${t("hi")}`))).toBe("de: Hi");
  });
});

describe("head tags and sitemaps", () => {
  test("hreflang links need site.url; og:locale uses an underscore", () => {
    const base = {
      title: "About",
      path: "/de/about",
      description: null,
      image: null,
      url: "https://example.com/de/about",
      frontmatter: {},
      headings: [],
    };
    const tags = headTags({
      ...base,
      locale: "pt-BR",
      locales: ["en", "de"],
      type: "website",
      article: null,
      alternates: [
        { locale: "en", path: "/about", url: "https://example.com/about" },
        { locale: "de", path: "/de/about", url: null },
      ],
    });
    expect(tags).toContain('<link rel="alternate" hreflang="en" href="https://example.com/about">');
    expect(tags).not.toContain('hreflang="de"');
    expect(tags).toContain('<meta property="og:locale" content="pt_BR">');
  });

  test("the sitemap lists every locale and links the versions it lists", () => {
    const paths = sitemapPaths(null, ["/", "/about", "/login"], ["/login"], CONFIG);
    expect(paths).toEqual(["/", "/de", "/about", "/de/about"]);
    const xml = sitemapXml("https://example.com", ["/about", "/de/about", "/"], CONFIG);
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(xml).toContain(
      '<url><loc>https://example.com/about</loc><xhtml:link rel="alternate" hreflang="en" href="https://example.com/about"/>' +
        '<xhtml:link rel="alternate" hreflang="de" href="https://example.com/de/about"/>' +
        '<xhtml:link rel="alternate" hreflang="x-default" href="https://example.com/about"/></url>',
    );
    // `/de` is not listed, so `/` names no German alternate.
    expect(xml).toContain(
      '<url><loc>https://example.com/</loc><xhtml:link rel="alternate" hreflang="en" href="https://example.com/"/>' +
        '<xhtml:link rel="alternate" hreflang="x-default" href="https://example.com/"/></url>',
    );
  });
});

describe("prerendering and the built sitemap", () => {
  test("every planned path is prerendered in every locale", async () => {
    const root = temp({ "app/pages/index.whip": "p x\n", "app/pages/about.whip": "p x\n" });
    const config = { i18n: { locales: ["en", "de"], defaultLocale: "en" }, prerender: { exclude: ["/de/about"] } };
    expect((await planPrerender(config, root, "all")).paths).toEqual(["/", "/de", "/about"]);
    const prefix = { i18n: { locales: ["en", "de"], defaultLocale: "en", strategy: "prefix" } };
    expect((await planPrerender(prefix, root, "all")).paths).toEqual(["/en", "/de", "/en/about", "/de/about"]);
  });

  test("the sitemap of a build names the alternates it wrote", async () => {
    const dir = temp({});
    const config = { site: { url: "https://example.com" }, i18n: { locales: ["en", "de"], defaultLocale: "en" } };
    const file = await writeSitemap(config, dir, ["/", "/de"]);
    expect(await Bun.file(file ?? "").text()).toContain('hreflang="de" href="https://example.com/de"/>');
  });
});
