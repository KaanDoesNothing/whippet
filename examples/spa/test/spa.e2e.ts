/**
 * The SPA example in Chromium (decisions 0014 and 0500 to 0509), served from its build output by a static host
 * under a strict Content Security Policy (no inline scripts or styles, no `unsafe-eval`; `connect-src` allows only
 * the API):
 *
 * - `--static --spa`: shells load, `pending` turns into data, a page change refetches and aborts the request it
 *   replaces, errors show and retry, links swap without a reload, a deep link works through `200.html`, and without
 *   JavaScript the shell and its noscript message show.
 * - `--static`: pages prerendered with their data hydrate from the payload, and smooth navigation between them
 *   never calls the API from the browser.
 *
 * Run with `bun test ./examples/spa/test/spa.e2e.ts` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser } from "../../../packages/whippet/test/e2e-browser.ts";
import { startBlogApi, type BlogApi } from "../api/server";
import { buildExample, removeBuild, serveStatic, type StaticHost } from "./server";

setDefaultTimeout(60_000);

/** Retries `fn` until the matcher passes. */
const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });

let browser: Browser;
let api: BlogApi;
let spaDir: string;
let staticDir: string;
let spa: StaticHost;
let prerendered: StaticHost;
let context: BrowserContext;
let page: Page;
let violations: string[];
/** API requests the browser made and that failed (aborted ones included). */
let failed: string[];

beforeAll(async () => {
  browser = await launchBrowser();
  api = startBlogApi(0);
  // Built one after the other: both write the example's dist/.
  spaDir = await buildExample(api, ["--static", "--spa"]);
  staticDir = await buildExample(api, ["--static"]);
  spa = serveStatic(spaDir, api.url);
  prerendered = serveStatic(staticDir, api.url);
});

afterAll(async () => {
  await browser.close();
  await Promise.all([spa.stop(), prerendered.stop(), api.stop()]);
  await Promise.all([removeBuild(spaDir), removeBuild(staticDir)]);
});

async function open(context: BrowserContext): Promise<Page> {
  const opened = await context.newPage();
  await opened.exposeFunction("reportViolation", (text: string) => {
    violations.push(text);
  });
  await opened.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const report: unknown = Reflect.get(window, "reportViolation");
      if (typeof report === "function") {
        Reflect.apply(report, window, [`${event.violatedDirective} ${event.blockedURI}`]);
      }
    });
  });
  opened.on("requestfailed", (request) => {
    if (request.url().startsWith(api.url)) failed.push(new URL(request.url()).pathname + new URL(request.url()).search);
  });
  return opened;
}

beforeEach(async () => {
  violations = [];
  failed = [];
  api.requests.length = 0;
  api.delays.clear();
  api.failing.clear();
  context = await browser.newContext();
  page = await open(context);
});

afterEach(async () => {
  expect(violations).toEqual([]);
  await context.close();
});

const titles = () => page.locator("#posts li a").allTextContents();
const status = () => page.locator("#status").textContent();
const mark = () =>
  page.evaluate(() => {
    Reflect.set(window, "whippetMark", true);
  });
const marked = () => page.evaluate(() => Reflect.get(window, "whippetMark") === true);

describe("--static --spa", () => {
  test("the shell shows pending, then the posts from the API", async () => {
    api.delays.set("/posts?page=1", 400);
    await page.goto(`${spa.url}/`);
    expect(await status()).toBe("Loading posts…");
    await poll(titles).toEqual(["Post number 1", "Post number 2", "Post number 3"]);
    expect(await page.locator("#page").textContent()).toBe("Page 1 of 3");
    expect(api.requests).toEqual(["/posts?page=1"]);
  });

  test("a page change fetches again and aborts the request it replaces", async () => {
    await page.goto(`${spa.url}/`);
    await poll(titles).toHaveLength(3);
    api.delays.set("/posts?page=2", 1500);
    await page.locator("#next").click();
    await poll(() => api.requests.includes("/posts?page=2")).toBe(true);
    await page.locator("#next").click();
    await poll(titles).toEqual(["Post number 7"]);
    expect(await page.locator("#page").textContent()).toBe("Page 3 of 3");
    await poll(() => failed).toEqual(["/posts?page=2"]);
    // The slow answer never overwrites the newer one.
    await Bun.sleep(1600);
    expect(await titles()).toEqual(["Post number 7"]);
    expect(await page.locator("#previous").isDisabled()).toBe(false);
  });

  test("an error shows, and Try again loads it", async () => {
    api.failing.add("/posts?page=1");
    await page.goto(`${spa.url}/`);
    await poll(status).toBe("Could not load the posts: Request failed: 500 Internal Server Error");
    api.failing.clear();
    await page.locator("#retry").click();
    await poll(titles).toHaveLength(3);
  });

  test("links swap the page without a reload, and the post page fetches its post", async () => {
    await page.goto(`${spa.url}/`);
    await poll(titles).toHaveLength(3);
    await mark();
    await page.locator("#posts a", { hasText: "Post number 2" }).click();
    await poll(() => page.locator("article h1").textContent()).toBe("Post number 2");
    expect(page.url()).toBe(`${spa.url}/posts/2`);
    expect(await marked()).toBe(true);
    expect(api.requests).toContain("/posts/2");
  });

  test("a deep link loads through the 200.html fallback", async () => {
    await page.goto(`${spa.url}/posts/5`);
    await poll(() => page.locator("article h1").textContent()).toBe("Post number 5");
    expect(page.url()).toBe(`${spa.url}/posts/5`);
    expect(spa.requests).toContain("/posts/[id]");
  });

  test("an unknown post shows the API's error", async () => {
    await page.goto(`${spa.url}/posts/99`);
    await poll(status).toBe("Request failed: 404 Not Found");
  });

  test("without JavaScript the shell and its noscript message show", async () => {
    const quiet = await browser.newContext({ javaScriptEnabled: false });
    const plain = await quiet.newPage();
    await plain.goto(`${spa.url}/`);
    expect(await plain.locator("#status").textContent()).toBe("Loading posts…");
    expect(await plain.locator("noscript p").count()).toBe(1);
    expect(await plain.locator("noscript p").isVisible()).toBe(true);
    expect(await plain.locator("noscript p").textContent()).toContain("Turn on JavaScript to read them.");
    expect(api.requests).toEqual([]);
    await quiet.close();
  });
});

describe("--static with data fetched at build time", () => {
  test("the page hydrates from the payload without asking the API", async () => {
    await page.goto(`${prerendered.url}/`);
    expect(await titles()).toEqual(["Post number 1", "Post number 2", "Post number 3"]);
    expect(await page.locator("#status").count()).toBe(0);
    await Bun.sleep(300);
    expect(api.requests).toEqual([]);
  });

  test("smooth navigation uses the next page's payload, not the API", async () => {
    await page.goto(`${prerendered.url}/`);
    await mark();
    await page.locator("#posts a", { hasText: "Post number 3" }).click();
    await poll(() => page.locator("article h1").textContent()).toBe("Post number 3");
    await page.locator("nav a", { hasText: "Posts" }).click();
    await poll(titles).toHaveLength(3);
    expect(await marked()).toBe(true);
    expect(api.requests).toEqual([]);
  });

  test("changing the page after hydration fetches in the browser", async () => {
    await page.goto(`${prerendered.url}/`);
    await page.locator("#next").click();
    await poll(titles).toEqual(["Post number 4", "Post number 5", "Post number 6"]);
    expect(api.requests).toEqual(["/posts?page=2"]);
  });
});
