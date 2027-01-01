/**
 * The interactive walkthrough on /concepts/one-click (decision 0336), on the built static site as a static host
 * serves it: the island's runtime and client bundle must be in dist/public, and the steps must work from the
 * keyboard. Needs `bun run docs:build` first, which `bun run check` runs before the browser tests.
 *
 * The page is served with a Content Security Policy without `unsafe-eval` or inline scripts, as a static host can
 * send it (decision 0363); a violation fails the test. Styles allow `unsafe-inline` for the highlighted code's
 * `style` attributes.
 *
 * Run with `bun run e2e` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { type Browser, type BrowserContext } from "playwright";
import { launchBrowser, recordViolations } from "../../../packages/whippet/test/e2e-browser.ts";
import { serveStatic } from "../lib/serve";

setDefaultTimeout(60_000);

let browser: Browser;
let server: ReturnType<typeof serveStatic>;

const POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'";

/** Serves every page of the site to `context` with {@link POLICY}, as a static host's headers would. */
async function enforcePolicy(context: BrowserContext): Promise<void> {
  await context.route(`${server.url.origin}/**`, async (route) => {
    if (route.request().resourceType() !== "document") {
      await route.continue();
      return;
    }
    const response = await route.fetch({ maxRedirects: 0 });
    await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": POLICY } });
  });
}

beforeAll(async () => {
  server = serveStatic(join(import.meta.dir, "../dist/public"), 0);
  browser = await launchBrowser();
});

afterAll(async () => {
  await browser.close();
  await server.stop(true);
});

test("the walkthrough steps forward and back, and says where each step happens", async () => {
  const context = await browser.newContext();
  await enforcePolicy(context);
  const violations: string[] = [];
  await recordViolations(context, (text) => violations.push(text));
  const page = await context.newPage();
  const failed: string[] = [];
  page.on("response", (response) => {
    if (response.status() >= 400) failed.push(response.url());
  });
  const response = await page.goto(new URL("/concepts/one-click", server.url).href);
  expect(response?.headers()["content-security-policy"]).toBe(POLICY);
  const status = page.locator("#walk-title + ol + p");
  const where = page.locator('[aria-label="Where it happens"] [aria-current="location"]');
  const back = page.getByRole("button", { name: "Back" });
  const next = page.getByRole("button", { name: "Next" });

  expect(await status.textContent()).toBe("Step 1 of 6: The click");
  expect(await where.textContent()).toBe("Browser");
  expect(await back.isDisabled()).toBe(true);

  await next.click();
  await expect.poll(() => status.textContent(), { timeout: 5000 }).toBe("Step 2 of 6: The request");
  expect(await where.textContent()).toBe("Network");
  expect(await page.getByRole("heading", { name: "2. The request" }).isVisible()).toBe(true);
  expect(await page.getByRole("heading", { name: "1. The click" }).isVisible()).toBe(false);

  // From the keyboard: Next keeps focus, so Enter moves on again.
  await next.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => where.textContent(), { timeout: 5000 }).toBe("Server");
  await back.click();
  await expect.poll(() => status.textContent(), { timeout: 5000 }).toBe("Step 2 of 6: The request");

  expect(failed).toEqual([]);
  expect(violations).toEqual([]);
  await context.close();
});
