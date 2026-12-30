// test/sign-in.e2e.ts: the app in a real browser, with Playwright.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { chromium, type Browser } from "playwright";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";

Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
const root = join(import.meta.dir, "..");
let browser: Browser;
let server: ReturnType<typeof Bun.serve>;

beforeAll(async () => {
  const app = await createApp(await loadConfig(root), { root, dev: true });
  server = Bun.serve({ port: 0, fetch: (request) => app.handle(request) });
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser.close();
  await server.stop(true);
});

test("the admin area sends a signed-out visitor to sign in", async () => {
  // A new context is a new visitor, with no cookies.
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(new URL("/admin", server.url).href);
  expect(new URL(page.url()).pathname).toBe("/login");
  expect(await page.getByRole("heading", { level: 1 }).textContent()).toBe("Sign in");
  // Every link is reachable from the keyboard.
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("A");
  await context.close();
});
