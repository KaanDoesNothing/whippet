/**
 * The quality-of-life helpers in Chromium (decisions 0510 to 0519), under the example's strict Content Security
 * Policy: toasts are announced in a live region, `confirm()` returns focus, `copy()` and `share()` give feedback,
 * shortcuts and their help dialog work from the keyboard alone, formats match between server and browser, relative
 * times update, and emoji are named for screen readers (axe).
 *
 * Run with `bun test ./examples/helpers/test/helpers.e2e.ts` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import AxeBuilder from "@axe-core/playwright";
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser, windowsWebKit } from "../../../packages/whippet/test/e2e-browser.ts";
import { startHelpersExample, type HelpersServer } from "./server";

setDefaultTimeout(30_000);

/** Retries `fn` until the matcher passes; five seconds, because a cold Chromium can be slow on CI. */
const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

let browser: Browser;
let server: HelpersServer;
let context: BrowserContext;
let page: Page;
let violations: string[];

beforeAll(async () => {
  browser = await launchBrowser();
  server = await startHelpersExample();
});

afterAll(async () => {
  await browser.close();
  await server.stop();
});

afterEach(async () => {
  expect(violations).toEqual([]);
  await context.close();
});

/** Opens a page of the example in a fresh context that records CSP violations. */
async function open(path = "", options: { withoutShare?: boolean; clock?: boolean } = {}): Promise<void> {
  context = await browser.newContext();
  page = await context.newPage();
  violations = [];
  await page.exposeFunction("reportViolation", (text: string) => {
    violations.push(text);
  });
  await page.addInitScript((withoutShare: boolean) => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const report: unknown = Reflect.get(window, "reportViolation");
      if (typeof report === "function")
        Reflect.apply(report, window, [`${event.violatedDirective} ${event.blockedURI}`]);
    });
    // Desktop browsers without a share sheet: `share()` falls back to copying the link.
    if (withoutShare) Reflect.deleteProperty(Navigator.prototype, "share");
  }, options.withoutShare === true);
  if (options.clock === true) await page.clock.install();
  await page.goto(server.url + path);
  // Every script is a module, so the page is interactive once they ran.
  await page.waitForFunction(() => document.querySelector("[data-w-toasts]") !== null);
}

const toasts = () => page.locator("[data-w-toasts]");

/**
 * What the clipboard holds, pasted with the keyboard into a field as a person would. `navigator.clipboard.readText()`
 * needs a permission only Chromium lets a test grant (decision 0845), and pasting checks the real clipboard too.
 */
async function pasted(): Promise<string> {
  await page.evaluate(() => {
    const field = document.createElement("textarea");
    field.id = "pasted";
    document.body.append(field);
    field.focus();
  });
  await page.keyboard.press("ControlOrMeta+V");
  const text = await page.locator("#pasted").inputValue();
  await page.evaluate(() => document.getElementById("pasted")?.remove());
  return text;
}

describe("toasts", () => {
  test("a toast from browser code is announced in the polite status region and closes with Escape", async () => {
    await open();
    await expect(toasts().getAttribute("role")).resolves.toBe("status");
    await expect(toasts().getAttribute("aria-live")).resolves.toBe("polite");
    await page.click("#hello");
    await poll(() => toasts().textContent()).toContain("Hello there");
    await page.locator("[data-w-toast] button").focus();
    await page.keyboard.press("Escape");
    await poll(() => page.locator("[data-w-toast]").count()).toBe(0);
  });

  test("a toast stays while the pointer is on it and leaves after its time", async () => {
    await open("", { clock: true });
    await page.click("#hello");
    await page.hover("[data-w-toast]");
    await page.clock.runFor(8000);
    await expect(page.locator("[data-w-toast]").count()).resolves.toBe(1);
    await page.mouse.move(0, 0);
    await page.clock.runFor(6000);
    await poll(() => page.locator("[data-w-toast]").count()).toBe(0);
  });
});

describe("confirm", () => {
  test("Escape cancels and focus returns to the button; confirming runs the action and its toast", async () => {
    await open();
    const first = page.locator("#notes li").first().locator("button.delete");
    await first.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: 'Delete "Buy milk"?' });
    await poll(() => dialog.isVisible()).toBe(true);
    // The safe answer has the focus.
    await poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe("Cancel");
    await page.keyboard.press("Escape");
    await poll(() => dialog.count()).toBe(0);
    await poll(() => page.evaluate(() => document.activeElement?.classList.contains("delete"))).toBe(true);
    await expect(page.locator("#notes li").count()).resolves.toBe(2);

    await page.keyboard.press("Enter");
    await poll(() => dialog.isVisible()).toBe(true);
    await page.keyboard.press("Tab");
    await poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe("Delete");
    await page.keyboard.press("Enter");
    await poll(() => page.locator("#notes li").count()).toBe(1);
    // `dispatch("toast", ...)` from the action, shown by the toasts script.
    await poll(() => toasts().textContent()).toContain("Note deleted.");
  });
});

describe("clipboard and share", () => {
  test("copy() writes the clipboard and says so", async () => {
    await open();
    await page.click("#copy");
    await poll(() => toasts().textContent()).toContain("Copied");
    // Playwright's WebKit on Windows keeps its own clipboard, which no paste reaches (decision 0845).
    if (!windowsWebKit()) await expect(pasted()).resolves.toBe("https://example.com/invite");
  });

  test("share() without the Web Share API copies the link", async () => {
    await open("", { withoutShare: true });
    await page.click("#share");
    await poll(() => toasts().textContent()).toContain("Link copied");
    if (!windowsWebKit()) await expect(pasted()).resolves.toBe("https://example.com/helpers");
  });
});

describe("keyboard shortcuts", () => {
  test("mod+K, single keys that wait while typing, and the ? help dialog, by keyboard alone", async () => {
    await open();
    const apple = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.userAgent));
    await expect(page.getAttribute("#search-button", "aria-keyshortcuts")).resolves.toBe(
      apple ? "Meta+K" : "Control+K",
    );
    await page.keyboard.press(apple ? "Meta+k" : "Control+k");
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe("search");
    // Typing `h` in the field is text, not the "Say hello" shortcut, and `?` is text too.
    await page.keyboard.type("h?");
    await expect(page.inputValue("#search")).resolves.toBe("h?");
    await expect(page.locator("[data-w-toast]").count()).resolves.toBe(0);
    await expect(page.locator("dialog[data-w-shortcuts]").count()).resolves.toBe(0);
    // In a search field the first Escape clears the text; the second closes the dialog.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await poll(() => page.locator("#search-dialog").isVisible()).toBe(false);
    // WebKit can keep focus in the closed dialog's field for a moment; a key pressed then is typing (decision 0845).
    await poll(() => page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(false);

    await page.keyboard.press("h");
    await poll(() => toasts().textContent()).toContain("Hello there");

    const before = await page.evaluate(() => document.activeElement?.id);
    await page.keyboard.press("Shift+Slash");
    const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await poll(() => help.isVisible()).toBe(true);
    await expect(help.locator("dd").allTextContents()).resolves.toEqual(["Search", "Say hello", "Keyboard shortcuts"]);
    await expect(help.locator("dt").first().textContent()).resolves.toBe(apple ? "⌘K" : "CtrlK");
    // Axe reads colours, so the entrance fade must be over.
    await page.waitForFunction(() => document.getAnimations().length === 0);
    const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).include("dialog").analyze();
    expect(
      axe.violations.map((violation) => `${violation.id} ${violation.nodes.map((node) => node.html).join(" ")}`),
    ).toEqual([]);
    await page.keyboard.press("Escape");
    await poll(() => help.count()).toBe(0);
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe(before);
  });
});

describe("formats", () => {
  test("the browser computes the same text the server wrote, and follows a locale change", async () => {
    const html = await (await fetch(server.url)).text();
    const served = (id: string) => new RegExp(`id="${id}"[^>]*>([^<]*)<`).exec(html)?.[1];
    await open();
    for (const id of ["format-date", "format-number", "format-currency", "format-bytes", "format-list"]) {
      await expect(page.textContent(`#${id}`)).resolves.toBe(served(id) ?? "missing");
    }
    await expect(page.textContent("#format-date")).resolves.toBe("December 30, 2026");
    await page.click("#german");
    await poll(() => page.textContent("#format-date")).toBe("30. Dezember 2026");
    // `Intl` puts a no-break space before the euro sign.
    await expect(page.textContent("#format-currency")).resolves.toBe("19,90 €");
  });

  test("relative times follow the clock store", async () => {
    await open("", { clock: true });
    const time = page.locator("#notes li").first().locator("time");
    await expect(time.textContent()).resolves.toBe("5 minutes ago");
    await page.clock.runFor(3 * 60_000);
    await poll(() => time.textContent()).toBe("8 minutes ago");
  });
});

describe("emoji", () => {
  test("emoji in templates and Markdown are named images, and both pages pass axe", async () => {
    await open();
    await expect(page.getByRole("img", { name: "memo" }).textContent()).resolves.toBe("📝");
    const home = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(home.violations.map((violation) => violation.id)).toEqual([]);
    await page.goto(`${server.url}emoji`);
    await expect(page.getByRole("img", { name: "party popper" }).textContent()).resolves.toBe("🎉");
    await expect(page.locator("code").textContent()).resolves.toBe(":tada:");
    const markdown = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(markdown.violations.map((violation) => violation.id)).toEqual([]);
  });
});
