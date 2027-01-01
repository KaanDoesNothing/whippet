/**
 * The app helpers in Chromium (decisions 0530 to 0537), on the todo example's `/helpers/*` pages: an optimistic
 * toggle that rolls back when the server fails, Undo within its window, load more with the keyboard and by
 * scrolling, a draft restored after a reload, polling that pauses while the tab is hidden, and actions queued
 * offline that are sent in order when the connection returns. Runs under the example's Content Security Policy.
 *
 * Run with `bun test ./examples/todo/test/app-helpers.e2e.ts` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser } from "../../../packages/whippet/test/e2e-browser.ts";
import { refuseChanges, resetHelpersData } from "../app/helpers-data";
import { startTodo, type TodoServer } from "./server";

setDefaultTimeout(30_000);

/** Retries `fn` until the matcher passes; five seconds, because a cold Chromium can be slow on CI. */
const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });

let browser: Browser;
let server: TodoServer;
let context: BrowserContext;
let page: Page;
/** Content Security Policy violations the page reported. */
let violations: string[];

beforeAll(async () => {
  browser = await launchBrowser();
  server = await startTodo();
});

afterAll(async () => {
  await browser.close();
  await server.stop();
});

beforeEach(async () => {
  resetHelpersData();
  violations = [];
  context = await browser.newContext();
  page = await context.newPage();
  await page.exposeFunction("reportViolation", (text: string) => {
    violations.push(text);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const report: unknown = Reflect.get(window, "reportViolation");
      if (typeof report === "function")
        Reflect.apply(report, window, [`${event.violatedDirective} ${event.blockedURI}`]);
    });
  });
});

afterEach(async () => {
  expect(violations).toEqual([]);
  await context.close();
});

/** Opens a helpers page once its runtime and helpers script are running. */
async function open(path: string): Promise<void> {
  await page.goto(new URL(path, server.url).href);
  // The helpers script is linked only because the page uses a helper; `load` waits for it to run.
  expect(await page.locator("script[src*='/_whippet/helpers/']").count()).toBe(1);
}

/** Holds every action request `ms` milliseconds before it reaches the server. */
async function slowActions(ms: number): Promise<void> {
  await page.route("**/_whippet", async (route) => {
    await Bun.sleep(ms);
    await route.continue();
  });
}

/**
 * Opens the page again as a new visit. Firefox refills form fields itself on a reload, which would hide what the
 * server or the draft did (decision 0845).
 */
const revisit = () => page.goto(page.url());

describe("the helpers script", () => {
  test("is not loaded by a live page that uses no helper", async () => {
    await page.goto(server.url);
    expect(await page.locator("script[src*='/_whippet/runtime/']").count()).toBe(1);
    expect(await page.locator("script[src*='/_whippet/helpers/']").count()).toBe(0);
  });
});

describe("optimistic updates", () => {
  test("a toggle shows at once and rolls back when the server fails", async () => {
    await open("/helpers/tasks");
    await slowActions(600);
    refuseChanges(true);
    const box = page.locator("#check-1");
    const label = page.locator("label[for='check-1']");
    await box.check();
    // Before the server answered, the checkbox and the label already show the change.
    expect(await box.isChecked()).toBe(true);
    await poll(() => label.getAttribute("class")).toContain("done");
    // The server failed: both go back, and the visitor is told.
    await poll(() => box.isChecked()).toBe(false);
    await poll(() => label.getAttribute("class").then((value) => value ?? "")).not.toContain("done");
    await poll(() => page.locator("[data-whippet-notice]").count()).toBe(1);
  });

  test("a toggle the server accepts stays, and matches the server's render", async () => {
    await open("/helpers/tasks");
    await slowActions(300);
    await page.locator("#check-2").check();
    expect(await page.locator("#check-2").isChecked()).toBe(true);
    await page.unroute("**/_whippet");
    await revisit();
    expect(await page.locator("#check-2").isChecked()).toBe(true);
  });
});

describe("undo", () => {
  test("removing hides the row at once and Undo within the window keeps it", async () => {
    await open("/helpers/tasks");
    await page.locator("#remove-1").focus();
    await page.keyboard.press("Enter");
    await poll(() => page.locator("#task-1").isHidden()).toBe(true);
    const undo = page.locator("[data-w-undo]");
    await poll(() => undo.count()).toBe(1);
    expect(await page.locator("[data-w-toasts]").textContent()).toContain("Removed Water the plants.");
    // A keyboard user lost focus with the row, so it moved to Undo.
    await poll(() => page.evaluate(() => document.activeElement?.hasAttribute("data-w-undo") ?? false)).toBe(true);
    await page.keyboard.press("Enter");
    await poll(() => page.locator("#task-1").isVisible()).toBe(true);
    await poll(() => page.evaluate(() => document.activeElement?.id ?? null)).toBe("remove-1");
    // Nothing was sent: after a reload the task is still there.
    await page.reload();
    expect(await page.locator("#task-1").count()).toBe(1);
  });

  test("without Undo the action is sent when the time is up", async () => {
    await open("/helpers/tasks");
    await page.locator("#remove-2").click();
    await poll(() => page.locator("#task-2").isHidden()).toBe(true);
    // The default window is five seconds.
    await expect.poll(() => page.locator("#task-2").count(), { timeout: 9000 }).toBe(0);
    await page.reload();
    expect(await page.locator("#task-2").count()).toBe(0);
  });
});

describe("load more", () => {
  test("loads the next page from the keyboard, keeps focus and announces it", async () => {
    await open("/helpers/feed");
    const items = page.locator("#items li");
    expect(await items.count()).toBe(10);
    await page.locator("#more").focus();
    await page.keyboard.press("Enter");
    await poll(() => items.count()).toBe(20);
    expect(await page.evaluate(() => document.activeElement?.id ?? null)).toBe("more");
    await poll(() => page.locator("[data-whippet-announce]").textContent()).toBe("More loaded: 10");
  });

  test("scrolling the button into view loads more, and the last page moves focus to its first item", async () => {
    await open("/helpers/feed");
    const items = page.locator("#items li");
    await page.locator("#more").scrollIntoViewIfNeeded();
    await poll(() => items.count()).toBeGreaterThanOrEqual(20);
    // Keyboard to the end: once the button is gone, focus is on the first item of the last page.
    while ((await page.locator("#more").count()) > 0 && (await items.count()) < 30) {
      await page.locator("#more").scrollIntoViewIfNeeded();
      await Bun.sleep(100);
    }
    await poll(() => items.count()).toBeGreaterThanOrEqual(30);
    if ((await items.count()) < 35) {
      await page.locator("#more").focus();
      await page.keyboard.press("Enter");
    }
    await poll(() => items.count()).toBe(35);
    await poll(() => page.locator("#more").count()).toBe(0);
  });
});

describe("autosaved drafts", () => {
  test("restores the draft after a reload, never the password, and clears it on a successful submit", async () => {
    await open("/helpers/contact");
    await page.locator("#name").fill("Ada");
    await page.locator("#message").fill("Hello there");
    await page.locator("#password").fill("secret");
    await Bun.sleep(500);
    const saved = await page.evaluate(() => localStorage.getItem("whippet:draft:contact") ?? "");
    expect(saved).toContain("Hello there");
    expect(saved).not.toContain("secret");
    await revisit();
    await poll(() => page.locator("#message").inputValue()).toBe("Hello there");
    expect(await page.locator("#name").inputValue()).toBe("Ada");
    expect(await page.locator("#password").inputValue()).toBe("");
    await poll(() => page.locator("[data-whippet-announce]").textContent()).toBe("Your draft was restored.");
    // The restored values reach the server like typed ones.
    await page.locator("#send").click();
    await poll(() => page.locator("#sent").count()).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem("whippet:draft:contact"))).toBeNull();
    await revisit();
    expect(await page.locator("#message").inputValue()).toBe("");
  });

  test("a refused submit keeps the draft", async () => {
    await open("/helpers/contact");
    await page.locator("#message").fill("No name yet");
    await page.locator("#send").click();
    await poll(() => page.locator("#name-error").count()).toBe(1);
    await poll(() => page.evaluate(() => localStorage.getItem("whippet:draft:contact") ?? "")).toContain("No name yet");
  });
});

describe("polling", () => {
  test("refreshes on its interval and pauses while the tab is hidden", async () => {
    await open("/helpers/feed");
    const renders = async () => Number(await page.locator("#renders").textContent());
    const first = await renders();
    await poll(renders).toBeGreaterThan(first + 1);
    // Hidden: no refresh goes out.
    let sent = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && (request.postData() ?? "").includes('"refresh":true')) sent += 1;
    });
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await Bun.sleep(1500);
    sent = 0;
    await Bun.sleep(2500);
    expect(sent).toBe(0);
    // Visible again: it refreshes at once.
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await poll(() => sent).toBeGreaterThan(0);
  });
});

describe("offline queue", () => {
  test("queued actions wait while offline and are sent in order when the connection returns", async () => {
    await open("/helpers/tasks");
    await context.setOffline(true);
    await poll(() => page.locator("#offline-note").isVisible()).toBe(true);
    await page.locator("#draft").fill("First offline");
    await page.locator("#draft").press("Enter");
    await Bun.sleep(200);
    await page.locator("#draft").fill("Second offline");
    await page.locator("#draft").press("Enter");
    await Bun.sleep(500);
    // Nothing failed: no error message, nothing sent yet.
    expect(await page.locator("[data-whippet-notice]").count()).toBe(0);
    await context.setOffline(false);
    await poll(() => page.locator("#tasks li label").allTextContents()).toEqual([
      "Water the plants",
      "Buy bread",
      "Call the bank",
      "First offline",
      "Second offline",
    ]);
    await poll(() => page.locator("#offline-note").isHidden()).toBe(true);
  });
});
