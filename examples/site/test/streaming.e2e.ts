/**
 * Streamed pages in Chromium under a strict Content-Security-Policy (decisions 0740 to 0742): the status page's
 * first bytes arrive long before its slow check finishes, the check's result replaces the pending message in place
 * without an inline script, and without JavaScript the layout stays whole with the pending message showing.
 *
 * Run with `bun test ./examples/site/test/streaming.e2e.ts` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { type Browser } from "playwright";
import { launchBrowser } from "../../../packages/whippet/test/e2e-browser.ts";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";
import extendApp from "../app/server";
import { CHECK_DELAY } from "../app/status";

setDefaultTimeout(60_000);

Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
const root = join(import.meta.dir, "..");
let browser: Browser;
let server: ReturnType<typeof Bun.serve>;
let base = "";

beforeAll(async () => {
  const config = await loadConfig(root);
  // No inline script anywhere; development inlines component styles, so styles may be inline here.
  const strict = {
    ...config,
    securityHeaders: {
      contentSecurityPolicy: {
        directives: {
          "default-src": ["'self'"],
          "script-src": ["'self'"],
          "style-src": ["'self'", "'unsafe-inline'"],
          "object-src": ["'none'"],
          "base-uri": ["'self'"],
        },
      },
    },
  };
  const app = extendApp(await createApp(strict, { root, dev: true }));
  server = Bun.serve({ port: 0, fetch: (request) => app.handle(request) });
  base = `http://127.0.0.1:${String(server.port)}`;
  browser = await launchBrowser();
  // One request first, so compiling the templates is not part of what is measured.
  await (await fetch(`${base}/status`)).text();
});
afterAll(async () => {
  await browser.close();
  await server.stop(true);
});

describe("the status page", () => {
  test("the first bytes arrive long before the slow check, the rest in the same response", async () => {
    const start = performance.now();
    const response = await fetch(`${base}/status`, { headers: { "accept-encoding": "br" } });
    const reader = response.body?.getReader();
    const first = await reader?.read();
    const firstByte = performance.now() - start;
    let text = new TextDecoder().decode(first?.value);
    for (;;) {
      const next = await reader?.read();
      if (next === undefined || next.done) break;
      text += new TextDecoder().decode(next.value);
    }
    const full = performance.now() - start;
    console.log(`status page: first bytes ${firstByte.toFixed(1)} ms, whole page ${full.toFixed(1)} ms`);
    expect(firstByte).toBeLessThan(CHECK_DELAY / 2);
    expect(full).toBeGreaterThanOrEqual(CHECK_DELAY - 20);
    expect(text).toContain('<template data-w-chunk="1">');
    expect(response.headers.get("link")).toContain("rel=preload");
  });

  test("with JavaScript, the result replaces the pending message in place, under a strict policy", async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const violations: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" && /Content Security Policy/i.test(message.text()))
        violations.push(message.text());
    });
    const loaded = page.goto(`${base}/status`, { waitUntil: "commit" });
    await page.waitForSelector("#checking", { state: "visible" });
    expect(await page.locator("#services").count()).toBe(0);
    await loaded;
    await page.waitForSelector("main > #services", { state: "visible" });
    expect(await page.locator("#checking").count()).toBe(0);
    expect(await page.locator("template[data-w-chunk]").count()).toBe(0);
    expect(await page.locator("main > #services li").allTextContents()).toEqual(["Database", "Email", "Search"]);
    // In the order the template wrote it: the heading and intro, then the result.
    const order = await page
      .locator("main > *")
      .evaluateAll((nodes) => nodes.map((node) => node.tagName.toLowerCase()));
    expect(order).toEqual(["h1", "p", "section"]);
    expect(violations).toEqual([]);
    await context.close();
  });

  test("without JavaScript, the layout stays whole and the pending message shows", async () => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(`${base}/status`);
    await page.waitForLoadState("load");
    expect(await page.locator("main > #checking").isVisible()).toBe(true);
    // The late content is in an inert template: it takes no space and shows nothing.
    expect(await page.locator("#services").count()).toBe(0);
    expect(await page.locator("template[data-w-chunk]").count()).toBe(1);
    const order = await page
      .locator("main > *")
      .evaluateAll((nodes) => nodes.map((node) => node.tagName.toLowerCase()));
    expect(order).toEqual(["h1", "p", "p"]);
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain("services are healthy");
    await context.close();
  });

  test("crawlers get the whole page", async () => {
    const crawler = await (
      await fetch(`${base}/status`, { headers: { "user-agent": "Googlebot/2.1 (+http://www.google.com/bot.html)" } })
    ).text();
    expect(crawler).toContain('id="services"');
    expect(crawler).not.toContain("data-w-chunk");
  });
});
