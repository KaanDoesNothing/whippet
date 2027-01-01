/**
 * The islands page of the todo example in Chromium, end to end (compiler, server, bundler and runtime): client
 * state with `show`, a store shared by two components and kept across a reload, a modal dialog with focus, Escape
 * and focus return, and the live task list inside the island, whose updates never reset the island's state. The
 * example's Content Security Policy has no `unsafe-eval`; nothing may be refused.
 *
 * Run with `bun run e2e`.
 */
import AxeBuilder from "@axe-core/playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser, pressFromKeyboard } from "../../../packages/whippet/test/e2e-browser.ts";
import { startTodo, type TodoServer } from "./server";

setDefaultTimeout(30_000);

const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

let browser: Browser;
let server: TodoServer;
let context: BrowserContext;
let page: Page;
let problems: string[];

beforeAll(async () => {
  browser = await launchBrowser();
  server = await startTodo();
});

afterAll(async () => {
  await browser.close();
  await server.stop();
});

const badge = () => page.locator(".badge").textContent();
const focusedId = () => page.evaluate(() => document.activeElement?.id ?? null);

/** Opens the page and waits until the client bundle connected the shop. */
async function open(): Promise<void> {
  await page.goto(`${server.url}islands`);
  await page.locator("#toggle-details").click();
  await poll(() => page.locator("#cart-details").isVisible()).toBe(true);
  await page.locator("#toggle-details").click();
  await poll(() => page.locator("#cart-details").isVisible()).toBe(false);
}

beforeEach(async () => {
  problems = [];
  context = await browser.newContext();
  page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
});

afterEach(async () => {
  await context.close();
  expect(problems).toEqual([]);
});

describe("the islands page", () => {
  test("show is hidden from the first paint, and the page links the runtime and one client bundle", async () => {
    await page.route("**/_whippet/runtime/*.js", async (route) => {
      await Bun.sleep(1000);
      await route.continue();
    });
    await page.goto(`${server.url}islands`, { waitUntil: "domcontentloaded" });
    expect(await page.locator("#cart-details").isVisible()).toBe(false);
    expect(await page.locator("#confirm").isVisible()).toBe(false);
    const scripts = await page.locator("script").evaluateAll((list) => list.map((item) => item.getAttribute("src")));
    expect(scripts).toHaveLength(2);
    expect(scripts[1]).toMatch(/^\/_whippet\/client\/[0-9a-f]{16}\.js$/);
    await page.waitForLoadState("load");
  });

  test("the store is shared by the badge and the shop, and kept across a reload", async () => {
    await open();
    await page.locator("#add-Apples").click();
    await page.locator("#add-Coffee").click();
    await poll(badge).toBe("Cart: 2 items");
    await page.locator("#toggle-details").click();
    expect(await page.locator("#toggle-details").getAttribute("aria-expanded")).toBe("true");
    await poll(() => page.locator("#cart-items").textContent()).toBe("Apples, Coffee");
    await page.reload();
    await poll(badge).toBe("Cart: 2 items");
  });

  test("the modal traps focus, closes on Escape, and gives focus back", async () => {
    await open();
    await page.locator("#add-Bread").click();
    await page.locator("#toggle-details").click();
    await pressFromKeyboard(page.locator("#clear"));
    await poll(() => page.locator("#confirm").evaluate((dialog) => dialog.matches(":modal"))).toBe(true);
    await poll(focusedId).toBe("confirm-yes");
    for (let i = 0; i < 3; i += 1) {
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(
        () => document.activeElement === document.body || !!document.activeElement?.closest("dialog"),
      );
      expect(inside).toBe(true);
    }
    await page.keyboard.press("Escape");
    await poll(() => page.locator("#confirm").isVisible()).toBe(false);
    await poll(focusedId).toBe("clear");
    expect(await badge()).toBe("Cart: 1 items");
    await pressFromKeyboard(page.locator("#clear"));
    await poll(focusedId).toBe("confirm-yes");
    await page.keyboard.press("Enter");
    await poll(badge).toBe("Cart: 0 items");
    await poll(focusedId).toBe("clear");
  });

  test("the live task list inside the island updates without resetting the island", async () => {
    await open();
    await page.locator("#add-Apples").click();
    await page.locator("#toggle-details").click();
    await page.getByLabel("New task").fill("Inside an island");
    await page.getByLabel("New task").press("Enter");
    await poll(() => page.locator("li label").allTextContents()).toContain("Inside an island");
    expect(await page.locator("#cart-details").isVisible()).toBe(true);
    expect(await badge()).toBe("Cart: 1 items");
    expect(await focusedId()).toBe("draft");
  });

  test("axe finds no WCAG 2.2 AA problems, with the panel and the dialog open", async () => {
    await open();
    await page.locator("#toggle-details").click();
    const closed = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(closed.violations.map((violation) => violation.id)).toEqual([]);
    await page.locator("#clear").click();
    await poll(() => page.locator("#confirm").isVisible()).toBe(true);
    const opened = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(opened.violations.map((violation) => violation.id)).toEqual([]);
  });
});
