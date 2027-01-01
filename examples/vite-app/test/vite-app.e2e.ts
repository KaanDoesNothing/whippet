/**
 * The Vite app example in Chromium (decisions 0473 and 0475): the server-rendered page runs its client code from
 * Vite's dev server, and editing a template reloads the page with the new markup.
 *
 * Run with `bun test ./examples/vite-app/test/vite-app.e2e.ts` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Browser } from "playwright";
import { launchBrowser } from "../../../packages/whippet/test/e2e-browser.ts";
import { start, type Started } from "../server";

setDefaultTimeout(30_000);

const home = join(import.meta.dir, "..", "src", "pages", "Home.whip");
let browser: Browser;
let server: Started;
let original = "";

beforeAll(async () => {
  original = await readFile(home, "utf8");
  browser = await launchBrowser();
  server = await start({ production: false, port: 0 });
});

afterAll(async () => {
  await writeFile(home, original);
  await browser.close();
  await server.stop();
});

test("the client component runs from Vite's dev server", async () => {
  const page = await browser.newPage();
  await page.goto(server.url);
  await expect(page.locator("#title").textContent()).resolves.toBe("Hello, Vite!");
  await page.click("#add");
  await page.click("#add");
  await expect.poll(() => page.locator("#count").textContent(), { timeout: 5000 }).toBe("2");
  await page.close();
});

test("editing a template reloads the page with the new markup", async () => {
  const page = await browser.newPage();
  await page.goto(server.url);
  // Wait for Vite's client to connect, so the reload message reaches the page.
  await page.waitForFunction(() =>
    performance.getEntriesByType("resource").some((e) => e.name.includes("/@vite/client")),
  );
  const reloaded = page.waitForEvent("load", { timeout: 10_000 });
  await writeFile(home, original.replace("h1#title Hello, {name}!", "h1#title Welcome, {name}!"));
  await reloaded;
  await expect.poll(() => page.locator("#title").textContent(), { timeout: 5000 }).toBe("Welcome, Vite!");
  await page.close();
});
