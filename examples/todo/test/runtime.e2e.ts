/**
 * The browser runtime against hand-written markup (decision 0170), in Chromium: bindings, the request queue,
 * morphing that keeps focus and typing, failures, 409, redirects, dispatched events, modifiers and pending state.
 *
 * Run with `bun run e2e` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845). Not a `*.test.ts` file,
 * so the unit run stays browser-free (decision 0045).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type Page } from "playwright";
import { launchBrowser } from "../../../packages/whippet/test/e2e-browser.ts";
import { startFixture, type Fixture } from "./fixture";

/** Retries `fn` until the matcher passes; five seconds, because a cold Chromium can be slow on CI. */
const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });

setDefaultTimeout(20_000);

let browser: Browser;
let fixture: Fixture;
let page: Page;

beforeAll(async () => {
  browser = await launchBrowser();
  fixture = startFixture();
});

afterAll(async () => {
  await browser.close();
  await fixture.stop();
});

beforeEach(async () => {
  fixture.reset();
  page = await browser.newPage();
  await page.goto(fixture.url);
});

afterEach(async () => {
  await page.close();
});

/** Waits until the endpoint has received `count` requests and the runtime has applied every answer. */
async function settle(count: number): Promise<void> {
  await poll(() => fixture.received.length).toBe(count);
  await page.waitForFunction(
    (snapshot) => document.querySelector("[data-whippet]")?.getAttribute("data-whippet") === snapshot,
    `snap-${String(count)}`,
  );
}

describe("bindings", () => {
  test("bound values are sent with the next action, not on every keystroke", async () => {
    await page.locator("#draft").pressSequentially("Buy milk");
    expect(fixture.received).toHaveLength(0);
    await page.locator("#add").click();
    await settle(1);
    expect(fixture.received[0]).toMatchObject({ snapshot: "snap-0", action: "add", bindings: { draft: "Buy milk" } });
    await poll(() => page.locator("#items li").allTextContents()).toEqual(["Buy milk"]);
    // Nothing was typed after sending, so the server's new value (empty) wins.
    expect(await page.locator("#draft").inputValue()).toBe("");
  });

  test("a value is sent once; unchanged bindings are not repeated", async () => {
    await page.locator("#agree").check();
    await page.locator("#inc").click();
    await settle(1);
    await page.locator("#inc").click();
    await settle(2);
    expect(fixture.received.map((request) => request.bindings)).toEqual([{ agree: true }, {}]);
    expect(await page.locator("#agree").isChecked()).toBe(true);
  });
});

describe("morphing keeps what the visitor is doing", () => {
  test("focus and caret stay in the search field while results update", async () => {
    const query = page.locator("#query");
    await query.focus();
    await query.pressSequentially("r", { delay: 20 });
    await poll(() => page.locator("#results li").allTextContents()).toEqual(["grace", "barbara"]);
    await query.fill("");
    await query.pressSequentially("al");
    await poll(() => page.locator("#results li").allTextContents()).toEqual(["alan"]);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("query");
    expect(await query.evaluate((input: HTMLInputElement) => [input.selectionStart, input.value])).toEqual([2, "al"]);
  });

  test("fast typing during a slow request is never lost", async () => {
    fixture.script.delay = 300;
    const draft = page.locator("#draft");
    await draft.pressSequentially("first");
    await draft.press("Enter");
    // Typed while the request is in flight; the server's answer clears the field it knew about.
    await draft.pressSequentially(" and more, typed quickly", { delay: 5 });
    await settle(1);
    await poll(() => page.locator("#items li").allTextContents()).toEqual(["first"]);
    expect(await draft.inputValue()).toBe("first and more, typed quickly");
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("draft");
    // What was typed meanwhile goes with the next action.
    await draft.press("Enter");
    await settle(2);
    expect(fixture.received[1]?.bindings).toEqual({ draft: "first and more, typed quickly" });
  });

  test("scroll positions survive a morph", async () => {
    await page.locator("#scroller").evaluate((element) => (element.scrollTop = 120));
    await page.locator("#inc").click();
    await settle(1);
    expect(await page.locator("#scroller").evaluate((element) => element.scrollTop)).toBe(120);
  });
});

describe("the request queue", () => {
  test("overlapping actions run one at a time, in order, each with the previous snapshot", async () => {
    fixture.script.delay = 100;
    for (let i = 0; i < 4; i += 1) await page.locator("#inc").click();
    await settle(4);
    expect(fixture.maxInFlight()).toBe(1);
    expect(fixture.received.map((request) => request.snapshot)).toEqual(["snap-0", "snap-1", "snap-2", "snap-3"]);
    expect(await page.locator("#count").textContent()).toBe("4");
  });

  test("a queued action sends the values it was called with, not what was typed while it waited", async () => {
    // A chat message sent while a push refresh was in flight went out with the next message's text, and the next
    // send was empty (decision 0766).
    fixture.script.delay = 300;
    const draft = page.locator("#draft");
    await page.locator("#inc").click();
    await draft.fill("first");
    await draft.press("Enter");
    // Typed while `add` waits behind `inc`.
    await draft.fill("second");
    await settle(2);
    expect(fixture.received[1]).toMatchObject({ action: "add", bindings: { draft: "first" } });
    await poll(() => page.locator("#items li").allTextContents()).toEqual(["first"]);
    // Typed after the call, so the answer that cleared the field it knew about keeps it.
    expect(await draft.inputValue()).toBe("second");
    await draft.press("Enter");
    await settle(3);
    expect(fixture.received[2]?.bindings).toEqual({ draft: "second" });
    await poll(() => page.locator("#items li").allTextContents()).toEqual(["first", "second"]);
  });

  test("pending attributes are set while an action is queued or running", async () => {
    fixture.script.delay = 300;
    const add = page.locator("#add");
    expect(await add.getAttribute("aria-busy")).toBe("false");
    await page.locator("#inc").click();
    // `pending()` follows every action; `pending(add)` only `add`.
    await poll(() => add.getAttribute("aria-busy")).toBe("true");
    expect(await add.isDisabled()).toBe(false);
    await page.locator("#draft").fill("x");
    await page.locator("#draft").press("Enter");
    await poll(() => add.isDisabled()).toBe(true);
    await settle(2);
    expect(await add.isDisabled()).toBe(false);
    expect(await add.getAttribute("aria-busy")).toBe("false");
  });
});

describe("answers other than an update", () => {
  test("a network failure shows a dismissible message and keeps the input; retrying sends it", async () => {
    await page.route("**/_whippet", (route) => route.abort("internetdisconnected"));
    const draft = page.locator("#draft");
    await draft.fill("Call Ada");
    await draft.press("Enter");
    const alert = page.getByRole("alert");
    await poll(() => alert.textContent()).toContain("Could not reach the server");
    expect(await draft.inputValue()).toBe("Call Ada");
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("draft");

    await page.unroute("**/_whippet");
    await page.getByRole("button", { name: "Try again" }).click();
    await settle(1);
    expect(fixture.received[0]?.bindings).toEqual({ draft: "Call Ada" });
    await poll(() => page.locator("#items li").allTextContents()).toEqual(["Call Ada"]);
    expect(await alert.count()).toBe(0);
  });

  test("the message can be dismissed from the keyboard and focus returns", async () => {
    await page.route("**/_whippet", (route) => route.abort());
    await page.locator("#inc").focus();
    await page.keyboard.press("Enter");
    await poll(() => page.getByRole("alert").count()).toBe(1);
    await page.getByRole("button", { name: "Dismiss" }).focus();
    await page.keyboard.press("Enter");
    expect(await page.getByRole("alert").count()).toBe(0);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("inc");
  });

  test("an error answer shows the server's message and keeps the input", async () => {
    fixture.script.override = () => Response.json({ error: "Invalid input." }, { status: 422 });
    await page.locator("#draft").fill("too long");
    await page.locator("#draft").press("Enter");
    await poll(() => page.getByRole("alert").textContent()).toContain("Invalid input.");
    expect(await page.locator("#draft").inputValue()).toBe("too long");
  });

  // 409: another build or an expired snapshot. 403: the snapshot belongs to another session (decision 0190).
  test.each([
    [409, { reload: true }],
    [403, { error: "Forbidden." }],
  ])("%d reloads the page", async (status, body) => {
    await page.evaluate(() => Reflect.set(window, "beforeReload", true));
    fixture.script.override = () => Response.json(body, { status });
    await Promise.all([page.waitForEvent("load"), page.locator("#inc").click()]);
    expect(await page.evaluate(() => Reflect.get(window, "beforeReload") as unknown)).toBeUndefined();
  });

  test("a redirect navigates, and queued actions are not sent", async () => {
    fixture.script.delay = 100;
    fixture.script.override = () => Response.json({ redirect: "/done" });
    await page.locator("#inc").click();
    await page.locator("#inc").click();
    await page.waitForURL(/\/done$/);
    expect(await page.locator("h1").textContent()).toBe("Done");
    expect(fixture.received).toHaveLength(1);
  });

  test("a redirect to a script URL is refused", async () => {
    fixture.script.override = () => Response.json({ redirect: "javascript:alert(1)" });
    await page.locator("#inc").click();
    await poll(() => page.getByRole("alert").count()).toBe(1);
    expect(new URL(page.url()).pathname).toBe("/");
  });

  test("dispatched events bubble from the root to window listeners and `.window` handlers", async () => {
    await page.evaluate(() => {
      window.addEventListener("saved", (event) => Reflect.set(window, "savedDetail", (event as CustomEvent).detail));
    });
    await page.locator("#save").click();
    // `on:saved.window={inc()}` in the fixture calls the second action.
    await settle(2);
    expect(await page.evaluate(() => Reflect.get(window, "savedDetail") as unknown)).toEqual({ id: 7 });
    expect(fixture.received.map((request) => [request.action, request.args])).toEqual([
      ["save", [7]],
      ["inc", []],
    ]);
    expect(await page.locator("#count").textContent()).toBe("1");
  });
});

describe("modifiers", () => {
  test("`.prevent` keeps the form from submitting", async () => {
    await page.locator("#draft").fill("x");
    await page.locator("#add").click();
    await settle(1);
    expect(new URL(page.url()).pathname).toBe("/");
  });

  test("`.once` runs a handler once, even after morphs", async () => {
    await page.locator("#once").click();
    await settle(1);
    await page.locator("#once").click();
    await page.locator("#inc").click();
    await settle(2);
    expect(fixture.received.map((request) => request.action)).toEqual(["inc", "inc"]);
  });

  test("`.stop` keeps the outer handler from running", async () => {
    await page.locator("#stop").click();
    await page.locator("#plain").click();
    await settle(2);
    expect(fixture.received.map((request) => request.action)).toEqual(["inc", "outer"]);
  });

  test("`.self` ignores events from children", async () => {
    await page.locator("#inner").click();
    await page.locator("#self").click({ position: { x: 200, y: 5 } });
    await settle(1);
  });

  test("key names filter keyboard events", async () => {
    await page.locator("#key").press("a");
    await page.locator("#key").press("Enter");
    await settle(1);
    expect(fixture.received).toHaveLength(1);
  });

  test("`.debounce` sends one request for a burst of input", async () => {
    await page.locator("#query").pressSequentially("grace", { delay: 5 });
    await settle(1);
    expect(fixture.received[0]).toMatchObject({ action: "search", bindings: { query: "grace" } });
  });
});
