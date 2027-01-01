/**
 * The real-time example in Chromium (decisions 0420 to 0428): two visitors in two browser contexts see each
 * other's messages without reloading, typed input and focus survive a pushed update, a WebSocket posts to the
 * room, navigation closes the stream, and the security checks hold in a real browser: a forged or borrowed listen
 * token and a cross-site WebSocket are refused. Runs under a strict Content Security Policy.
 *
 * Run with `bun test ./examples/realtime/test/realtime.e2e.ts` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser } from "../../../packages/whippet/test/e2e-browser.ts";
import { startRealtime, type RealtimeServer } from "./server";

setDefaultTimeout(30_000);

/** Retries `fn` until the matcher passes; five seconds, because a cold Chromium can be slow on CI. */
const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });

let browser: Browser;
let server: RealtimeServer;
let contexts: BrowserContext[];
/** Content Security Policy violations any page reported. */
let violations: string[];

beforeAll(async () => {
  browser = await launchBrowser();
  server = await startRealtime();
});

afterAll(async () => {
  await browser.close();
  await server.stop();
});

beforeEach(() => {
  server.reset();
  contexts = [];
  violations = [];
});

afterEach(async () => {
  expect(violations).toEqual([]);
  for (const context of contexts) await context.close();
});

/** A new visitor (own cookies, so own session) on the chat page, with its push stream open. */
async function visitor(): Promise<Page> {
  const context = await browser.newContext();
  contexts.push(context);
  const page = await context.newPage();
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
  const stream = page.waitForResponse((response) => response.url().endsWith("/_whippet/events"));
  await page.goto(server.url);
  expect((await stream).status()).toBe(200);
  return page;
}

/** The texts of the messages a page shows, without their authors. */
const messages = async (page: Page) =>
  (await page.locator("#messages li").allTextContents()).map((text) => text.replace(/^[^:]*:\s*/, ""));

async function send(page: Page, text: string): Promise<void> {
  await page.locator("#draft").fill(text);
  await page.locator("#send").click();
}

describe("two visitors", () => {
  test("a message sent on one page appears on the other without a reload", async () => {
    const ada = await visitor();
    const bob = await visitor();
    await markWindow(bob);
    await send(ada, "Hello from Ada");
    await poll(() => messages(bob)).toEqual(["Hello from Ada"]);
    await send(bob, "Hi Ada");
    await poll(() => messages(ada)).toEqual(["Hello from Ada", "Hi Ada"]);
    // Updated in place, not reloaded.
    expect(await bob.evaluate(() => Reflect.get(window, "whippetMark") === true)).toBe(true);
  });

  test("what the other visitor is typing, and their focus, survive the pushed update", async () => {
    const ada = await visitor();
    const bob = await visitor();
    await bob.locator("#draft").click();
    await bob.keyboard.type("half a thou");
    await send(ada, "Interrupting");
    await poll(() => messages(bob)).toEqual(["Interrupting"]);
    expect(await bob.locator("#draft").inputValue()).toBe("half a thou");
    expect(await bob.evaluate(() => document.activeElement?.id)).toBe("draft");
    await bob.keyboard.type("ght");
    await bob.locator("#send").click();
    await poll(() => messages(ada)).toEqual(["Interrupting", "half a thought"]);
  });

  test("a burst of messages arrives complete", async () => {
    const ada = await visitor();
    const bob = await visitor();
    for (const text of ["one", "two", "three", "four", "five"]) await send(ada, text);
    await poll(async () => (await messages(bob)).length).toBe(5);
    expect((await messages(bob)).at(-1)).toContain("five");
  });
});

describe("the WebSocket route", () => {
  test("posts to the room, and the socket hears what the room publishes", async () => {
    const ada = await visitor();
    const bob = await visitor();
    const heard = await bob.evaluate(
      () =>
        new Promise<string>((resolve, reject) => {
          const socket = new WebSocket(`${location.origin.replace("http", "ws")}/api/chat/socket`);
          socket.addEventListener("open", () => {
            socket.send(JSON.stringify({ text: "Over the socket" }));
          });
          socket.addEventListener("message", (event) => {
            resolve(String(event.data));
            socket.close();
          });
          socket.addEventListener("error", () => {
            reject(new Error("socket failed"));
          });
        }),
    );
    expect(JSON.parse(heard)).toEqual({ topic: "room:lobby", detail: { from: "socket" } });
    await poll(() => messages(ada)).toEqual(["Over the socket"]);
  });

  test("a WebSocket from another site is refused", async () => {
    const page = await visitor();
    await page.goto(server.evilUrl);
    const target = server.url.replace("http", "ws");
    const outcome = await page.evaluate(
      (url) =>
        new Promise<string>((resolve) => {
          const socket = new WebSocket(`${url}api/chat/socket`);
          socket.addEventListener("open", () => {
            resolve("open");
          });
          socket.addEventListener("error", () => {
            resolve("refused");
          });
        }),
      target,
    );
    expect(outcome).toBe("refused");
  });
});

describe("navigation", () => {
  test("leaving the chat closes the stream, and coming back opens a new one", async () => {
    const page = await visitor();
    await markWindow(page);
    const closed = page.waitForEvent("requestfailed", (request) => request.url().endsWith("/_whippet/events"));
    await page.locator("#about-link").click();
    await poll(() => page.locator("main h1").textContent()).toBe("About");
    await closed;
    // A swap, not a full load: the stream was released by the push script, not by unloading the page.
    expect(await page.evaluate(() => Reflect.get(window, "whippetMark") === true)).toBe(true);
    const reopened = page.waitForResponse((response) => response.url().endsWith("/_whippet/events"));
    await page.locator("#home-link").click();
    expect((await reopened).status()).toBe(200);
    const other = await visitor();
    await send(other, "After coming back");
    await poll(() => messages(page)).toEqual(["After coming back"]);
  });
});

describe("security", () => {
  /** The listen token of a page's chat component. */
  const tokenOf = async (page: Page) => (await page.locator("[data-w-listen]").getAttribute("data-w-listen")) ?? "";
  /** Opens a push stream from inside `page` with `token`, and returns the status. */
  const streamStatus = (page: Page, token: string) =>
    page.evaluate(
      async (tokens) => {
        const controller = new AbortController();
        const response = await fetch("/_whippet/events", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ tokens }),
          signal: controller.signal,
        });
        controller.abort();
        return response.status;
      },
      [token],
    );

  test("a forged listen token is refused", async () => {
    const ada = await visitor();
    const token = await tokenOf(ada);
    const [payload = "", signature = ""] = token.split(".");
    const claims = JSON.parse(atob(payload.replaceAll("-", "+").replaceAll("_", "/"))) as Record<string, unknown>; // A token's payload is a JSON object.
    const forged = btoa(JSON.stringify({ ...claims, k: ["room:secret"] }))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
    expect(await streamStatus(ada, `${forged}.${signature}`)).toBe(400);
    expect(await streamStatus(ada, token)).toBe(200);
  });

  test("another visitor's token is refused for this session", async () => {
    const ada = await visitor();
    const bob = await visitor();
    expect(await streamStatus(ada, await tokenOf(bob))).toBe(403);
  });
});

/** Marks the window; the mark survives an in-place update or a swap and is gone after a full load. */
async function markWindow(page: Page): Promise<void> {
  await page.evaluate(() => {
    Reflect.set(window, "whippetMark", true);
  });
}
