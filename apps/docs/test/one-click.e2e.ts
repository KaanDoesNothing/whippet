/**
 * The interactive walkthrough on /concepts/one-click (decision 0336), on the built static site as a static host
 * serves it: the island's runtime and client bundle must be in dist/public, and the steps must work from the
 * keyboard. Needs `bun run docs:build` first, which `bun run check` runs before the browser tests.
 *
 * Run with `bun run e2e` (Chromium once: `bunx playwright install chromium`).
 */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { chromium, type Browser } from "playwright";
import { serveStatic } from "../lib/serve";

setDefaultTimeout(60_000);

let browser: Browser;
let server: ReturnType<typeof serveStatic>;

beforeAll(async () => {
  server = serveStatic(join(import.meta.dir, "../dist/public"), 0);
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser.close();
  await server.stop(true);
});

test("the walkthrough steps forward and back, and says where each step happens", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const failed: string[] = [];
  page.on("response", (response) => {
    if (response.status() >= 400) failed.push(response.url());
  });
  await page.goto(new URL("/concepts/one-click", server.url).href);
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
  await context.close();
});
