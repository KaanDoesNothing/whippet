// test/counter.e2e.ts: the app in a real browser, with Playwright.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chromium, type Browser } from "playwright";
import { join } from "node:path";
import { createTestApp, signIn, type TestApp } from "whippet-lang/test";

let app: TestApp;
let browser: Browser;
let server: ReturnType<typeof Bun.serve>;

beforeAll(async () => {
  app = await createTestApp({ root: join(import.meta.dir, "..") });
  server = Bun.serve({ port: 0, fetch: (request) => app.handle(request) });
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser.close();
  await server.stop(true);
});

test("a signed-in visitor counts with the button", async () => {
  // Sign in through the app, then hand the session cookie to a new browser context: a new visitor.
  await signIn(app, { userId: 1 });
  const context = await browser.newContext();
  const session = app.cookies.get("whippet_session") ?? "";
  await context.addCookies([{ name: "whippet_session", value: session, url: server.url.href }]);
  const page = await context.newPage();
  await page.goto(new URL("/account", server.url).href);
  await page.getByRole("button", { name: "Add one" }).click();
  // The answer arrives asynchronously: poll for it.
  await expect.poll(() => page.getByText("Count: 1").count()).toBe(1);
  await context.close();
});
