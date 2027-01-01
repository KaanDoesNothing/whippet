/**
 * The todo example in Chromium, end to end: compiler, server and browser runtime together (milestone 5, item 5).
 * Focus while results update, fast typing, overlapping actions, network failure, a new build under an open page,
 * dispatched events, axe and the keyboard.
 *
 * Run with `bun run e2e` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import AxeBuilder from "@axe-core/playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser } from "../../../packages/whippet/test/e2e-browser.ts";
import { startTodo, type TodoServer } from "./server";

setDefaultTimeout(30_000);

/** Retries `fn` until the matcher passes; five seconds, because a cold Chromium can be slow on CI. */
const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

let browser: Browser;
let server: TodoServer;
let context: BrowserContext;
let page: Page;

beforeAll(async () => {
  browser = await launchBrowser();
  server = await startTodo();
});

afterAll(async () => {
  await browser.close();
  await server.stop();
});

beforeEach(async () => {
  // A new context is a new visitor: a new session cookie, so an empty list.
  context = await browser.newContext();
  page = await context.newPage();
  await page.goto(server.url);
});

afterEach(async () => {
  await context.close();
});

const draft = () => page.getByLabel("New task");
const titles = () => page.locator("li label").allTextContents();
const focusedId = () => page.evaluate(() => document.activeElement?.id ?? null);

/** Holds every action request `ms` milliseconds before it reaches the server. */
async function slowActions(ms: number): Promise<void> {
  await page.route("**/_whippet", async (route) => {
    await Bun.sleep(ms);
    await route.continue();
  });
}

async function addTask(title: string): Promise<void> {
  await draft().fill(title);
  await draft().press("Enter");
  await poll(titles).toContain(title);
}

describe("the todo list", () => {
  test("adds, toggles and removes tasks, all from the keyboard", async () => {
    // Tab from the top of the page reaches the field first.
    await page.keyboard.press("Tab");
    expect(await focusedId()).toBe("draft");
    await page.keyboard.type("Buy milk");
    await page.keyboard.press("Enter");
    await poll(titles).toEqual(["Buy milk"]);
    expect(await draft().inputValue()).toBe("");
    expect(await focusedId()).toBe("draft");

    // Field, Add, then the task's checkbox.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const checkbox = page.getByRole("checkbox", { name: "Buy milk" });
    expect(await checkbox.evaluate((element) => element === document.activeElement)).toBe(true);
    await page.keyboard.press("Space");
    await poll(() => page.getByText("0 of 1 left").count()).toBe(1);
    expect(await checkbox.isChecked()).toBe(true);
    expect(await checkbox.evaluate((element) => element === document.activeElement)).toBe(true);

    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await poll(titles).toEqual([]);
    expect(await page.getByText("Nothing to do yet.").count()).toBe(1);
  });

  test("an empty task fails validation with an announced message", async () => {
    await draft().press("Enter");
    const error = page.getByRole("alert");
    await poll(() => error.textContent()).toBe("Enter a task.");
    expect(await draft().getAttribute("aria-invalid")).toBe("true");
    expect(await draft().getAttribute("aria-describedby")).toBe("draft-error");
    await addTask("Now it works");
    expect(await page.getByRole("alert").count()).toBe(0);
  });

  test("each visitor has their own list", async () => {
    await addTask("Mine");
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await otherPage.goto(server.url);
    expect(await otherPage.locator("li label").count()).toBe(0);
    await other.close();
  });

  test("the list survives a reload", async () => {
    await addTask("Kept");
    await page.reload();
    expect(await titles()).toEqual(["Kept"]);
  });
});

describe("live updates in the browser", () => {
  test("focus stays in the field while other results update", async () => {
    await addTask("First");
    await slowActions(300);
    await page.getByRole("checkbox", { name: "First" }).check();
    // The toggle is in flight; the visitor moves on and types.
    await draft().focus();
    await draft().pressSequentially("Second", { delay: 10 });
    await poll(() => page.getByText("0 of 1 left").count()).toBe(1);
    expect(await focusedId()).toBe("draft");
    expect(await draft().inputValue()).toBe("Second");
    expect(await draft().evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(6);
  });

  test("fast typing during a slow request is never lost", async () => {
    await slowActions(400);
    await draft().pressSequentially("Water the plants");
    await draft().press("Enter");
    await draft().pressSequentially(", then the garden", { delay: 5 });
    await poll(titles).toEqual(["Water the plants"]);
    expect(await draft().inputValue()).toBe("Water the plants, then the garden");
    expect(await focusedId()).toBe("draft");
  });

  test("overlapping actions are queued and applied in order", async () => {
    for (const title of ["One", "Two", "Three"]) await addTask(title);
    // Every action takes 150 ms; the test records what was sent and how many were in flight at once.
    const sent: { action: string; args: unknown[]; snapshot: string }[] = [];
    const answered: string[] = [];
    let inFlight = 0;
    let most = 0;
    await page.route("**/_whippet", async (route) => {
      // The runtime always posts JSON (decision 0170).
      sent.push(JSON.parse(route.request().postData() ?? "{}") as (typeof sent)[number]);
      inFlight += 1;
      most = Math.max(most, inFlight);
      await Bun.sleep(150);
      const response = await route.fetch();
      // The endpoint answers JSON; an update carries the next snapshot.
      answered.push((JSON.parse(await response.text()) as { snapshot: string }).snapshot);
      inFlight -= 1;
      await route.fulfill({ response });
    });
    await page.getByRole("checkbox", { name: "One" }).click();
    await page.getByRole("checkbox", { name: "Two" }).click();
    await page.getByRole("button", { name: "Remove Three" }).click();
    await page.getByRole("checkbox", { name: "One" }).click();
    await poll(titles).toEqual(["One", "Two"]);
    await poll(() => page.getByText("1 of 2 left").count()).toBe(1);
    expect(await page.getByRole("checkbox", { name: "One" }).isChecked()).toBe(false);
    expect(await page.getByRole("checkbox", { name: "Two" }).isChecked()).toBe(true);
    expect(sent.map((request) => request.action)).toEqual(["toggle", "toggle", "remove", "toggle"]);
    expect(most).toBe(1);
    // Each request carried the snapshot the previous answer signed.
    expect(sent.slice(1).map((request) => request.snapshot)).toEqual(answered.slice(0, 3));
  });

  test("a network failure shows a dismissible message and keeps what was typed", async () => {
    await page.route("**/_whippet", (route) => route.abort("internetdisconnected"));
    await draft().fill("Offline task");
    await draft().press("Enter");
    await poll(() => page.getByRole("alert").textContent()).toContain("Could not reach the server");
    expect(await draft().inputValue()).toBe("Offline task");

    await page.unroute("**/_whippet");
    await page.getByRole("button", { name: "Try again" }).click();
    await poll(titles).toEqual(["Offline task"]);
    expect(await page.getByRole("alert").count()).toBe(0);
  });

  test("a new build under an open page reloads it (409)", async () => {
    await addTask("Before the deploy");
    await server.deploy("second");
    await Promise.all([page.waitForEvent("load"), page.getByRole("checkbox", { name: "Before the deploy" }).check()]);
    // The reloaded page is the new build's, and the action can be repeated there.
    await page.getByRole("checkbox", { name: "Before the deploy" }).check();
    await poll(() => page.getByText("0 of 1 left").count()).toBe(1);
  });

  test("dispatch() fires a DOM event that reaches window listeners", async () => {
    await page.evaluate(() => {
      window.addEventListener("todo-added", (event) => Reflect.set(window, "added", (event as CustomEvent).detail));
    });
    await addTask("Tell the page");
    expect(await page.evaluate(() => Reflect.get(window, "added") as unknown)).toEqual({ title: "Tell the page" });
  });

  test("everything works under the example's policy without unsafe-eval, and nothing is refused", async () => {
    const refused: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") refused.push(message.text());
    });
    const response = await page.reload();
    const policy = response?.headers()["content-security-policy"] ?? "";
    expect(policy).toContain("script-src 'self'");
    expect(policy).not.toContain("unsafe-eval");
    await addTask("Under a policy");
    await page.getByRole("checkbox", { name: "Under a policy" }).check();
    await poll(() => page.getByText("0 of 1 left").count()).toBe(1);
    expect(refused).toEqual([]);
  });

  test("the page only loads the runtime it links, and nothing exposes Alpine", async () => {
    const scripts = await page
      .locator("script")
      .evaluateAll((elements) => elements.map((element) => element.getAttribute("src")));
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toMatch(/^\/_whippet\/runtime\/[0-9a-f]{16}\.js$/);
    expect(await page.evaluate(() => "Alpine" in window)).toBe(false);
    expect(await page.locator("[x-data], [x-on], [\\@click]").count()).toBe(0);
  });
});

describe("accessibility", () => {
  test("axe finds no WCAG 2.2 AA problems, empty, with tasks, and with an error", async () => {
    const check = async (state: string) => {
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const problems = results.violations.map((violation) => `${state}: ${violation.id} (${violation.help})`);
      expect(problems).toEqual([]);
    };
    await check("empty");
    await addTask("Check contrast");
    await page.getByRole("checkbox", { name: "Check contrast" }).check();
    await poll(() => page.getByText("0 of 1 left").count()).toBe(1);
    await check("with a done task");
    await draft().press("Enter");
    await poll(() => page.getByRole("alert").count()).toBe(1);
    await check("with an error");
  });

  test("the failure message is reachable and dismissible from the keyboard", async () => {
    await page.route("**/_whippet", (route) => route.abort());
    await draft().fill("Typed");
    await draft().press("Enter");
    await poll(() => page.getByRole("alert").count()).toBe(1);
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
    // From the field: Add, then the message's buttons come last in the page.
    await page.keyboard.press("Tab");
    for (let i = 0; i < 10 && (await page.evaluate(() => document.activeElement?.textContent)) !== "Dismiss"; i++) {
      await page.keyboard.press("Tab");
    }
    await page.keyboard.press("Escape");
    expect(await page.getByRole("alert").count()).toBe(0);
    expect(await focusedId()).toBe("draft");
    expect(await draft().inputValue()).toBe("Typed");
  });
});
