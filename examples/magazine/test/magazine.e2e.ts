/**
 * The magazine's full edition in a real browser, built and served as `whippet start` serves it (prerendered pages
 * from files, the rest rendered): accessibility in both themes and both languages, dark mode without a flash,
 * images that never move the page, search in the browser, the forms without JavaScript, page weight, and no
 * broken link on the way.
 *
 * Run with `bun test ./examples/magazine/test/magazine.e2e.ts`. `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it
 * in another browser (decision 0845).
 */
import AxeBuilder from "@axe-core/playwright";
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "playwright";
import {
  launchBrowser,
  loadState,
  recordViolations,
  e2eBrowserName,
} from "../../../packages/whippet/test/e2e-browser.ts";
import { buildEdition, startBuilt, type Served } from "./builds";

setDefaultTimeout(120_000);

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** HTML + CSS + JS a page downloads, uncompressed, in bytes. The numbers are in README.md. */
const PAGE_BUDGET = 64 * 1024;
const PAGES = ["/", "/fr", "/page/2", "/articles/kiln", "/fr/articles/glacier", "/tags/craft", "/authors"];
const MORE = ["/fr/authors/ines-vautrin", "/about", "/search", "/fr/contact", "/newsletter", "/nowhere"];

let browser: Browser;
let server: Served;
let contexts: BrowserContext[] = [];
const violations: string[] = [];

beforeAll(async () => {
  await buildEdition("full");
  server = await startBuilt();
  browser = await launchBrowser();
});

afterAll(async () => {
  await browser.close();
  await server.stop();
});

afterEach(async () => {
  for (const context of contexts) await context.close();
  contexts = [];
  // No page of the magazine breaks its Content Security Policy.
  expect(violations.splice(0)).toEqual([]);
});

const url = (path: string): string => new URL(path, server.url).href;

/** A new visitor; browser errors fail the test. */
async function visitor(options: BrowserContextOptions = {}): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext(options);
  if (options.javaScriptEnabled !== false) await recordViolations(context, (text) => violations.push(text));
  contexts.push(context);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return { page, errors };
}

describe("accessibility", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`axe finds nothing on any page in ${colorScheme} mode`, async () => {
      const { page, errors } = await visitor({ colorScheme });
      for (const path of [...PAGES, ...MORE]) {
        await page.goto(url(path), { waitUntil: "load" });
        expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(
          colorScheme === "dark",
        );
        const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
        expect(results.violations.map((violation) => `${path}: ${violation.id} (${violation.help})`)).toEqual([]);
      }
      expect(errors).toEqual([]);
    });
  }
});

describe("dark mode", () => {
  test("the toggle switches, is remembered, and the next page is dark before it paints", async () => {
    const { page } = await visitor({ colorScheme: "light" });
    await page.goto(url("/articles/loom"), { waitUntil: "load" });
    const toggle = page.getByRole("button", { name: "Dark mode" });
    await expect.poll(() => toggle.getAttribute("aria-pressed")).toBe("false");
    await toggle.click();
    await expect.poll(() => page.evaluate(() => document.documentElement.className)).toContain("dark");
    await expect.poll(() => toggle.getAttribute("aria-pressed")).toBe("true");
    // The head script sets the class before the body exists: check at the first script that can run.
    await page.addInitScript(() => {
      document.addEventListener("readystatechange", () => {
        if (document.readyState === "interactive") {
          Reflect.set(window, "firstClass", document.documentElement.className);
        }
      });
    });
    await page.goto(url("/fr/tags/food"), { waitUntil: "load" });
    expect(await page.evaluate(() => String(Reflect.get(window, "firstClass")))).toContain("dark");
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(background).toBe("rgb(23, 21, 19)");
    // The toggle is a plain button that the color mode script runs: no page but search loads the browser runtime,
    // and the next page's toggle says it is pressed (decision 0925).
    expect(await page.locator("button[data-color-toggle]").getAttribute("aria-pressed")).toBe("true");
    const scripts = await page.evaluate(() =>
      performance.getEntriesByType("resource").map((entry) => new URL(entry.name).pathname),
    );
    expect(scripts.filter((path) => /\/_whippet\/(?:runtime|client)\//.test(path))).toEqual([]);
    // Back to light, remembered too.
    await page.locator("button[data-color-toggle]").click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("whippet-color-mode"))).toBe("light");
  });
});

describe("images", () => {
  test("every image has its box before it loads, so nothing moves", async () => {
    const { page } = await visitor();
    // Hold every photo back, so the layout is measured before any image arrives.
    await page.route("**/_whippet/assets/**", () => undefined);
    await page.goto(url("/"), { waitUntil: "domcontentloaded" });
    const boxes = await page.evaluate(() =>
      [...document.querySelectorAll("img")].map((image) => {
        const box = image.getBoundingClientRect();
        return {
          complete: image.complete && image.naturalWidth > 0,
          ratio: box.height > 0 ? box.width / box.height : 0,
        };
      }),
    );
    expect(boxes.length).toBe(4);
    for (const box of boxes) {
      expect(box.complete).toBe(false);
      expect(box.ratio).toBeCloseTo(16 / 9, 1);
    }
  });

  test("the browser picks a small copy for a narrow screen", async () => {
    const { page } = await visitor({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 });
    await page.goto(url("/articles/kiln"), { waitUntil: "load" });
    const source = await page.locator("img.hero").evaluate((image: HTMLImageElement) => image.currentSrc);
    expect(source).toMatch(/\.(?:320|640)w\.jpg$/);
    // No sideways scrolling at 360 px.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });
});

describe("search", () => {
  test("finds stories in the browser, ignoring accents, in the page's language", async () => {
    const { page, errors } = await visitor();
    await page.goto(url("/fr/search"), { waitUntil: "load" });
    const box = page.getByLabel("Chercher une histoire");
    await box.fill("maree");
    await expect
      .poll(() => page.locator(".hits a").allTextContents())
      .toEqual(["Marcher dans le marais salant à marée basse"]);
    await expect.poll(() => page.getByText("1 histoire correspond.").count()).toBe(1);
    await box.fill("artisanat");
    await expect.poll(() => page.locator(".hits li").count()).toBe(3);
    await box.fill("zzzz");
    await expect.poll(() => page.getByText("Aucune histoire ne correspond.").count()).toBe(1);
    await page.locator(".hits a").first().waitFor({ state: "detached" });
    await box.fill("four a bois");
    await page.getByRole("link", { name: "Trois jours à cuire un four à bois" }).click();
    await page.waitForURL(/\/fr\/articles\/kiln$/);
    expect(errors).toEqual([]);
  });
});

describe("without JavaScript", () => {
  test("pages, pagination, languages and the search notice work", async () => {
    const { page } = await visitor({ javaScriptEnabled: false });
    await page.goto(url("/"), { waitUntil: loadState(false) });
    await page.getByRole("link", { name: "Older stories →" }).click();
    await page.waitForURL(/\/page\/2$/);
    await page.getByRole("link", { name: "FR", exact: true }).click();
    await page.waitForURL(/\/fr\/page\/2$/);
    expect(await page.locator("html").getAttribute("lang")).toBe("fr");
    await page.goto(url("/search"), { waitUntil: loadState(false) });
    // Playwright's text search skips noscript, so read the notice by its selector.
    expect(await page.locator("noscript .notice").isVisible()).toBe(true);
  });

  test("a refused contact message shows its messages on the prerendered page; an accepted one thanks", async () => {
    const { page } = await visitor({ javaScriptEnabled: false });
    await page.goto(url("/fr/contact"), { waitUntil: loadState(false) });
    await page.getByLabel("E-mail").fill("pas une adresse");
    await page.getByLabel("Message").fill("Court");
    // The post redirects back to the same address, so wait for that page itself rather than for the URL.
    const back = page.waitForResponse(
      (response) => response.request().method() === "GET" && response.url() === url("/fr/contact"),
    );
    await page.getByRole("button", { name: "Envoyer le message" }).click();
    await back;
    await page.waitForLoadState("domcontentloaded");
    // The page was prerendered; after a refused post it is rendered again to show the messages (decision 0913).
    // The built server is in production, so the values travel in a `Secure` cookie, which Playwright's WebKit keeps
    // but never sends over plain http://127.0.0.1, on Windows and Linux alike (Chromium and Firefox treat it as
    // secure). Over https, where production runs, WebKit sends it.
    if (e2eBrowserName() !== "webkit") {
      expect(await page.locator("#field-name-error").textContent()).toBe("Ce champ est obligatoire.");
      expect(await page.locator("#field-message-error").textContent()).toBe("Écrivez au moins 10 caractères.");
      expect(await page.getByLabel("E-mail").inputValue()).toBe("pas une adresse");
    }
    await page.getByLabel("Votre nom").fill("Wren Halloway");
    await page.getByLabel("E-mail").fill("wren@example.com");
    await page.getByLabel("Message").fill("Une correction sur les ponts.");
    await page.getByRole("button", { name: "Envoyer le message" }).click();
    await page.waitForURL(/\/fr\/contact\?sent=1$/);
    expect(await page.getByRole("status").textContent()).toContain("Merci");
    // A minute later the form is the prerendered file again, empty.
    await page.goto(url("/fr/contact"), { waitUntil: loadState(false) });
    expect(await page.locator("#field-name-error").textContent()).toBe("");
  });

  test("the newsletter form asks the visitor to confirm by email", async () => {
    const { page } = await visitor({ javaScriptEnabled: false });
    await page.goto(url("/newsletter"), { waitUntil: loadState(false) });
    await page.getByLabel("Email").fill("reader@example.com");
    await page.getByRole("button", { name: "Subscribe" }).click();
    await page.waitForURL(/\/newsletter\?sent=1$/);
    expect(await page.getByRole("status").textContent()).toContain("Open it to confirm");
  });
});

describe("weight and links", () => {
  test(`each page downloads at most ${String(PAGE_BUDGET / 1024)} kB of HTML, CSS and JS`, async () => {
    const { page } = await visitor();
    const weights: Record<string, number> = {};
    for (const path of [...PAGES, ...MORE]) {
      let total = 0;
      const count = (response: import("playwright").Response): void => {
        const type = response.request().resourceType();
        if (type === "document" || type === "stylesheet" || type === "script") {
          void response.body().then(
            (body) => (total += body.byteLength),
            () => undefined,
          );
        }
      };
      page.on("response", count);
      await page.goto(url(path), { waitUntil: "networkidle" });
      await Bun.sleep(100);
      page.off("response", count);
      weights[path] = total;
    }
    console.log("page weight (bytes, uncompressed):", JSON.stringify(weights));
    expect(Object.entries(weights).filter(([, total]) => total > PAGE_BUDGET)).toEqual([]);
  });

  test("every link on the main pages answers, and the feeds are files of the build", async () => {
    const seen = new Set<string>();
    const broken: string[] = [];
    const { page } = await visitor();
    for (const path of PAGES) {
      await page.goto(url(path), { waitUntil: "domcontentloaded" });
      const hrefs = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLAnchorElement | HTMLLinkElement>("a[href], link[href]")].map((a) => a.href),
      );
      for (const href of hrefs) {
        if (!href.startsWith(server.url) || seen.has(href)) continue;
        seen.add(href);
        const response = await fetch(href, { redirect: "manual" });
        if (response.status !== 200) broken.push(`${path} → ${href}: ${String(response.status)}`);
      }
    }
    expect(broken).toEqual([]);
    expect(seen.size).toBeGreaterThan(40);
    const feed = await fetch(url("/fr/feed.xml"));
    expect(feed.headers.get("etag")).not.toBeNull();
    expect(await feed.text()).toContain("<language>fr</language>");
  });

  test("the browser's XML parser reads every feed without an error (decision 0921)", async () => {
    const { page } = await visitor();
    await page.goto(url("/"), { waitUntil: "domcontentloaded" });
    for (const path of ["/feed.xml", "/atom.xml", "/fr/feed.xml", "/fr/atom.xml"]) {
      const xml = await (await fetch(url(path))).text();
      const read = await page.evaluate((text) => {
        const doc = new DOMParser().parseFromString(text, "application/xml");
        return {
          error: doc.getElementsByTagName("parsererror").length > 0,
          root: doc.documentElement.localName,
          items: doc.querySelectorAll("item, entry").length,
        };
      }, xml);
      expect({ path, ...read }).toEqual({
        path,
        error: false,
        root: path.endsWith("feed.xml") ? "rss" : "feed",
        items: path.startsWith("/fr") ? 10 : 11,
      });
    }
  });
});
