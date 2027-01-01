/**
 * Color mode in Chromium under a strict Content-Security-Policy (decisions 0464 and 0465): no frame is painted in
 * the wrong mode, a saved choice wins over the system's, and the theme toggle (the `colorMode` store) switches the
 * page and remembers it. Also checks that icons and the self-hosted font load under the same policy.
 *
 * Run with `bun test ./examples/site/test/color-mode.e2e.ts` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser } from "../../../packages/whippet/test/e2e-browser.ts";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";
import extendApp from "../app/server";

setDefaultTimeout(60_000);

Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
const root = join(import.meta.dir, "..");
let browser: Browser;
let server: ReturnType<typeof Bun.serve>;
let base = "";
let contexts: BrowserContext[] = [];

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
});
afterAll(async () => {
  await browser.close();
  await server.stop(true);
});
afterEach(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  contexts = [];
});

interface Frame {
  readonly body: boolean;
  readonly mode: string;
}

/**
 * Opens `/about` with the system in `scheme` and, before any page script, records `<html>`'s class on every animation
 * frame until the first frame after the page loaded, and every CSP violation.
 */
async function open(
  scheme: "light" | "dark",
  saved: string | null = null,
): Promise<{ page: Page; frames: () => Promise<Frame[]> }> {
  const context = await browser.newContext({ colorScheme: scheme });
  contexts.push(context);
  const page = await context.newPage();
  await page.addInitScript((value) => {
    if (value !== null) localStorage.setItem("whippet-color-mode", value);
    const frames: Frame[] = [];
    const violations: string[] = [];
    Reflect.set(window, "__frames", frames);
    Reflect.set(window, "__violations", violations);
    document.addEventListener("securitypolicyviolation", (event) => violations.push(event.violatedDirective));
    const record = () => {
      // `<body>` exists once the parser reached it; only frames after that can show anything.
      frames.push({ body: document.querySelector("body") !== null, mode: document.documentElement.className });
      if (document.readyState === "complete") Reflect.set(window, "__recorded", true);
      else requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  }, saved);
  await page.goto(`${base}/about`);
  await page.waitForLoadState("load");
  // Chromium may fire `load` before its first rendering frame (a fast local page), so the recorder can still be
  // waiting for that frame here; reading earlier would see no painted frame at all.
  const frames = async () => {
    await expect
      .poll(() => page.evaluate(() => Reflect.get(window, "__recorded") === true), { timeout: 5000 })
      .toBe(true);
    return page.evaluate(() => Reflect.get(window, "__frames") as Frame[]);
  };
  return { page, frames };
}

const violations = (page: Page) => page.evaluate(() => Reflect.get(window, "__violations") as string[]);

describe("color mode under a strict CSP", () => {
  test("a dark system gets the dark class before anything is painted", async () => {
    const { page, frames } = await open("dark");
    const painted = (await frames()).filter((frame) => frame.body);
    expect(painted.length).toBeGreaterThan(0);
    for (const frame of painted) expect(frame.mode.split(" ")).toContain("dark");
    expect(await page.getAttribute("html", "style")).toContain("color-scheme: dark");
    expect(await violations(page)).toEqual([]);
  });

  test("a light system gets the light class, and a saved choice wins over the system", async () => {
    const light = await open("light");
    expect(await light.page.getAttribute("html", "class")).toBe("light");
    const saved = await open("dark", "light");
    for (const frame of (await saved.frames()).filter((item) => item.body)) expect(frame.mode).toBe("light");
    expect(await saved.page.getAttribute("html", "data-w-color-preference")).toBe("light");
  });

  test("the toggle switches the page, remembers the choice and keeps it on the next page", async () => {
    const { page } = await open("light");
    const toggle = page.locator("#theme-toggle");
    await expect.poll(() => toggle.getAttribute("aria-pressed"), { timeout: 5000 }).toBe("false");
    await toggle.click();
    await expect.poll(() => page.getAttribute("html", "class"), { timeout: 5000 }).toBe("dark");
    expect(await toggle.getAttribute("aria-pressed")).toBe("true");
    expect(await page.evaluate(() => localStorage.getItem("whippet-color-mode"))).toBe("dark");
    await page.goto(`${base}/`);
    expect(await page.getAttribute("html", "class")).toBe("dark");
    await expect.poll(() => page.locator("#theme-toggle").getAttribute("aria-pressed"), { timeout: 5000 }).toBe("true");
    expect(await violations(page)).toEqual([]);
  });

  test("icons are inline and the self-hosted font loads from the site", async () => {
    const requests: string[] = [];
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    page.on("request", (request) => requests.push(request.url()));
    await page.goto(`${base}/about`);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.locator("#theme-toggle svg[aria-hidden=true]").count()).toBe(1);
    expect(await page.evaluate(() => document.fonts.check('16px "Inter"'))).toBe(true);
    // Nothing is fetched from another origin.
    expect(requests.filter((url) => !url.startsWith(base))).toEqual([]);
    expect(requests.some((url) => /\/_whippet\/assets\/inter-400-700-normal\.[a-f0-9]{16}\.woff2$/.test(url))).toBe(
      true,
    );
  });
});
