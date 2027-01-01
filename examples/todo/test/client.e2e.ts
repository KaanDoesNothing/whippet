/**
 * Client components in Chromium against hand-written markup and modules (decisions 0260 and 0270), under a
 * Content Security Policy without `unsafe-eval` or any inline script or style: state, `show` without a flash,
 * text, attributes (unsafe URLs blocked), classes, styles, client bindings, `$event`, a shared store kept across
 * a reload, modal dialogs (focus, Escape, focus return), an island around a live component whose morphs keep
 * every client state, captured values, browser-evaluated action arguments and `pending()`.
 *
 * Run with `bun run e2e`. Not a `*.test.ts` file, so the unit run stays browser-free (decision 0045).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser, pressFromKeyboard } from "../../../packages/whippet/test/e2e-browser.ts";
import { startClientFixture, type ClientFixture } from "./client-fixture";

const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });

setDefaultTimeout(20_000);

let browser: Browser;
let fixture: ClientFixture;
let context: BrowserContext;
let page: Page;
/** Console errors and CSP reports of the current page; every test ends with none. */
let problems: string[];

beforeAll(async () => {
  browser = await launchBrowser();
  fixture = startClientFixture();
});

afterAll(async () => {
  await browser.close();
  await fixture.stop();
});

/** Opens the fixture and waits until the client bundle connected the island. */
async function open(): Promise<void> {
  await page.goto(fixture.url);
  await page.locator("#toggle").click();
  await poll(() => page.locator("#panel").isVisible()).toBe(true);
  await page.locator("#toggle").click();
  await poll(() => page.locator("#panel").isVisible()).toBe(false);
}

beforeEach(async () => {
  fixture.reset();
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

describe("under a strict Content Security Policy", () => {
  test("the page runs, and the policy really forbids eval and inline code", async () => {
    const response = await page.goto(fixture.url);
    expect(response?.headers()["content-security-policy"]).not.toContain("unsafe-eval");
    expect(response?.headers()["content-security-policy"]).toContain("style-src 'self'");
    await page.locator("#inc").click();
    await poll(() => page.locator("#count").textContent()).toBe("1");
    // Proves the policy is enforced. DevTools' own evaluation is exempt, so the probe is a page script that a
    // module of the page runs: an inline script, which the policy refuses like eval.
    const refused = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          document.addEventListener(
            "securitypolicyviolation",
            (event) => {
              resolve(event.violatedDirective);
            },
            {
              once: true,
            },
          );
          const script = document.createElement("script");
          script.textContent = "window.ran = true";
          document.head.append(script);
        }),
    );
    expect(refused).toStartWith("script-src");
    expect(await page.evaluate(() => "ran" in window)).toBe(false);
    // The violation from the probe above is expected; nothing else may have been refused. Chromium says "inline
    // script"; WebKit reports it as a page error naming 'unsafe-inline' (decision 0845).
    problems = problems.filter((text) => !text.includes("inline script") && !text.includes("'unsafe-inline'"));
  });

  test("a live root takes no box: display: contents comes from the runtime's stylesheet", async () => {
    await open();
    expect(await page.locator("[data-whippet]").getAttribute("style")).toBeNull();
    expect(await page.locator("[data-whippet]").evaluate((element) => getComputedStyle(element).display)).toBe(
      "contents",
    );
  });
});

describe("client state", () => {
  test("show is hidden from the first paint, before any script ran", async () => {
    fixture.script.runtimeDelay = 1500;
    await page.goto(fixture.url, { waitUntil: "domcontentloaded" });
    expect(await page.locator("#panel").isVisible()).toBe(false);
    expect(await page.locator("#dialog").isVisible()).toBe(false);
    await page.waitForLoadState("load");
  });

  test("handlers change state, and show, text, attributes, classes and styles follow", async () => {
    await open();
    await page.locator("#toggle").click();
    expect(await page.locator("#panel").isVisible()).toBe(true);
    expect(await page.locator("#toggle").getAttribute("aria-expanded")).toBe("true");
    await page.locator("#inc").click();
    await page.locator("#inc").click();
    await poll(() => page.locator("#count").textContent()).toBe("2");
    expect(await page.locator("#last").textContent()).toBe("click");
    expect(await page.locator("#cls").getAttribute("class")).toBe("active");
    expect(await page.locator("#styled").evaluate((element) => getComputedStyle(element).width)).toBe("20px");
  });

  test("bind:value writes client state, which is never sent to the server", async () => {
    await open();
    await page.locator("#name").fill("Ada");
    await poll(() => page.locator("#greet").textContent()).toBe("Hello Ada");
    await page.locator("#act").click();
    await poll(() => fixture.received.length).toBe(1);
    expect(fixture.received[0]?.bindings).toEqual({});
  });

  test("a URL attribute set from data goes through the server's allow list", async () => {
    await open();
    await page.locator("#name").fill("/users/1");
    await poll(() => page.locator("#link").getAttribute("href")).toBe("/users/1");
    await page.locator("#name").fill("javascript:alert(1)");
    await poll(() => page.locator("#link").getAttribute("href")).toBe("about:invalid#whippet-unsafe-url");
    await page.locator("#name").fill("");
    await poll(() => page.locator("#link").getAttribute("href")).toBeNull();
  });
});

describe("shared stores", () => {
  test("components on the page share one instance, kept across a reload of the tab", async () => {
    await open();
    await page.locator("#cart-add").click();
    await page.locator("#cart-add").click();
    await poll(() => page.locator("#badge").textContent()).toBe("2");
    expect(await page.locator("#cart-count").textContent()).toBe("2");
    await page.reload();
    await poll(() => page.locator("#badge").textContent()).toBe("2");
    expect(await page.locator("#cart-count").textContent()).toBe("2");
  });

  test("a store survives morphs of the live component", async () => {
    await open();
    await page.locator("#cart-add").click();
    await page.locator("#act").click();
    await poll(() => page.locator("#server-count").textContent()).toBe("1");
    expect(await page.locator("#badge").textContent()).toBe("1");
  });
});

describe("modal dialogs", () => {
  test("open as a modal with focus inside, close on Escape, and give focus back", async () => {
    await open();
    await pressFromKeyboard(page.locator("#open-dialog"));
    await poll(() => page.locator("#dialog").evaluate((dialog) => dialog.matches(":modal"))).toBe(true);
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe("dialog-input");
    // Focus stays in the dialog: the rest of the page is inert, and Tab wraps around inside (decision 0323).
    for (const key of ["Tab", "Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
      await page.keyboard.press(key);
      expect(await page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await poll(() => page.locator("#dialog").evaluate((dialog: HTMLDialogElement) => dialog.open)).toBe(false);
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe("open-dialog");
    // `on:close` put the state back, so the dialog opens again.
    await pressFromKeyboard(page.locator("#open-dialog"));
    await poll(() => page.locator("#dialog").evaluate((dialog: HTMLDialogElement) => dialog.open)).toBe(true);
    await page.locator("#dialog-close").click();
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe("open-dialog");
  });

  // The browser fires `close` in a later task, and may run a key pressed right after first. A reopen in between
  // must still open the dialog, and the late event must not close it again (decision 0867).
  const isOpen = () => page.locator("#dialog").evaluate((dialog: HTMLDialogElement) => dialog.open);
  async function staysOpen(): Promise<void> {
    await poll(isOpen).toBe(true);
    await page.waitForTimeout(150);
    expect(await isOpen()).toBe(true);
    // The state follows: the close button still closes it, and focus goes back.
    await page.locator("#dialog-close").click();
    await poll(isOpen).toBe(false);
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe("open-dialog");
  }

  test("Enter right after Escape opens the dialog again", async () => {
    await open();
    await pressFromKeyboard(page.locator("#open-dialog"));
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe("dialog-input");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    await staysOpen();
  });

  test('Enter right after a `method="dialog"` form closed it opens the dialog again', async () => {
    await open();
    await pressFromKeyboard(page.locator("#open-dialog"));
    await poll(isOpen).toBe(true);
    await pressFromKeyboard(page.locator("#dialog-ok"));
    await page.keyboard.press("Enter");
    await staysOpen();
  });

  test("a reopen in the same task as a close, by a form or from code, opens the dialog again", async () => {
    await open();
    for (const close of ["form", "code"]) {
      await pressFromKeyboard(page.locator("#open-dialog"));
      await poll(isOpen).toBe(true);
      await page.evaluate((how) => {
        const dialog = document.getElementById("dialog");
        if (!(dialog instanceof HTMLDialogElement)) return;
        if (how === "form") document.getElementById("dialog-ok")?.click();
        else dialog.close();
        document.getElementById("open-dialog")?.click();
      }, close);
      await staysOpen();
    }
  });

  test("a dialog a live action inserts opens, and focus returns to its opener when it is removed", async () => {
    await open();
    await page.locator("#live-open").focus();
    await page.keyboard.press("Enter");
    await poll(() => page.locator("#live-dialog").evaluate((dialog) => dialog.matches(":modal"))).toBe(true);
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe("live-close");
    await page.keyboard.press("Enter");
    await poll(() => page.locator("#live-dialog").count()).toBe(0);
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe("live-open");
  });
});

describe("an island around a live component", () => {
  test("actions get arguments evaluated in the browser and captured values; pending() follows the request", async () => {
    await open();
    await page.locator("#note").fill("from the browser");
    await poll(() => page.locator("#note-echo").textContent()).toBe("from the browser");
    fixture.script.delay = 600;
    await page.locator("#act").click();
    await poll(() => page.locator("#act").getAttribute("aria-busy")).toBe("true");
    await poll(() => page.locator("#server-count").textContent()).toBe("1");
    await poll(() => page.locator("#act").getAttribute("aria-busy")).toBe("false");
    expect(fixture.received[0]).toMatchObject({ action: "inc", args: [7, "from the browser"], bindings: {} });
  });

  test("morphing the live component keeps its own client state and the island's", async () => {
    await open();
    await page.locator("#toggle").click();
    await page.locator("#inc").click();
    await page.locator("#note").fill("kept");
    await page.locator("#act").click();
    await poll(() => page.locator("#server-count").textContent()).toBe("1");
    // The server rendered an empty note and an empty echo; the client state wins again after the morph.
    expect(await page.locator("#note").inputValue()).toBe("kept");
    await poll(() => page.locator("#note-echo").textContent()).toBe("kept");
    expect(await page.locator("#count").textContent()).toBe("1");
    expect(await page.locator("#panel").isVisible()).toBe(true);
  });

  test("names never leak: the inner component does not see the island's state", async () => {
    await open();
    await page.locator("#toggle").click();
    await poll(() => page.locator("#leak").textContent()).toBe("undefined");
  });
});
