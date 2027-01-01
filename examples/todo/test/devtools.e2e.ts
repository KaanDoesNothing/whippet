/**
 * The DevTools panel of `whippet dev` in Chromium (decisions 0440 to 0444), on the todo example under its strict
 * Content Security Policy: opened from the keyboard only, it shows the route and file of the page, the live
 * component's decoded snapshot and the action log, and passes axe.
 *
 * Run with `bun test ./examples/todo/test/devtools.e2e.ts` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import AxeBuilder from "@axe-core/playwright";
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { type Browser } from "playwright";
import { launchBrowser } from "../../../packages/whippet/test/e2e-browser.ts";
import { startDev, type DevServer } from "../../../packages/whippet/src/cli/dev";

setDefaultTimeout(60_000);

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 10_000 });

let browser: Browser;
let dev: DevServer;

beforeAll(async () => {
  Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
  dev = await startDev({ root: join(import.meta.dir, ".."), port: 0, hostname: "127.0.0.1", log: () => undefined });
  browser = await launchBrowser();
});

afterAll(async () => {
  await browser.close();
  await dev.close();
});

test("open with Shift+Alt+D, read the route, the snapshot and the action log, keyboard only, axe-clean", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const violations: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") violations.push(message.text());
  });
  await page.goto(dev.url);
  const toggle = page.getByRole("button", { name: "Whippet DevTools" });
  await toggle.waitFor();
  expect(await toggle.getAttribute("aria-expanded")).toBe("false");

  // Open from the keyboard: focus lands on the selected tab.
  await page.keyboard.press("Shift+Alt+KeyD");
  const panel = page.getByRole("complementary", { name: "Whippet DevTools" });
  await panel.waitFor();
  expect(await toggle.getAttribute("aria-expanded")).toBe("true");
  const pageTab = page.getByRole("tab", { name: "Page" });
  expect(await pageTab.getAttribute("aria-selected")).toBe("true");
  await poll(() => pageTab.evaluate((tab) => tab.getRootNode() instanceof ShadowRoot && tab.matches(":focus"))).toBe(
    true,
  );
  const body = page.getByRole("tabpanel");
  await poll(() => body.textContent()).toContain("app/pages/index.whip");
  expect(await body.textContent()).toContain("app/pages/_layout.whip");

  // Arrow keys move between tabs: Components, then Live.
  await page.keyboard.press("ArrowRight");
  await poll(() => body.textContent()).toContain("Todos");
  await page.keyboard.press("ArrowRight");
  expect(await page.getByRole("tab", { name: "Live" }).getAttribute("aria-selected")).toBe("true");
  await poll(() => body.textContent()).toContain("app/components/Todos");
  expect(await body.textContent()).toContain('"draft": ""');
  expect(await body.textContent()).toContain("No actions yet.");

  // An action on the page shows up in the log, and the new state in the snapshot.
  await page.getByLabel("New task").fill("Buy milk");
  await page.getByLabel("New task").press("Enter");
  await poll(() => body.textContent()).toContain("Action log");
  await poll(() => body.textContent()).toMatch(/app\/components\/Todosadd200[\d.]+ ms/);

  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);

  // Escape closes the panel and gives focus back to the button.
  await page.getByRole("tab", { name: "Live" }).focus();
  await page.keyboard.press("Escape");
  expect(await panel.isHidden()).toBe(true);
  await poll(() => toggle.evaluate((button) => button.matches(":focus"))).toBe(true);
  expect(violations).toEqual([]);
  await context.close();
});

test("fits a 360 px screen without scrolling sideways", async () => {
  const context = await browser.newContext({ viewport: { width: 360, height: 640 } });
  const page = await context.newPage();
  await page.goto(dev.url);
  await page.getByRole("button", { name: "Whippet DevTools" }).click();
  await page.getByRole("complementary", { name: "Whippet DevTools" }).waitFor();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
  await context.close();
});
