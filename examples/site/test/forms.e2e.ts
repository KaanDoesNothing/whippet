/**
 * The site's contact form and avatar upload in Chromium (decisions 0450 to 0458), with JavaScript on and off: the
 * same messages either way, values kept after a refused post, an upload too large, a page disguised as an image,
 * and upload progress.
 *
 * Run with `bun test ./examples/site/test/forms.e2e.ts` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845). Navigations without
 * JavaScript wait for `domcontentloaded`, not `load` (decision 0868).
 */
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser, loadState } from "../../../packages/whippet/test/e2e-browser.ts";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";
import extendApp from "../app/server";
import { received } from "../app/inbox";

setDefaultTimeout(60_000);

Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
const root = join(import.meta.dir, "..");
const files = mkdtempSync(join(tmpdir(), "whippet-site-files-"));
let browser: Browser;
let server: ReturnType<typeof Bun.serve>;
let base = "";
let contexts: BrowserContext[] = [];

beforeAll(async () => {
  const app = extendApp(await createApp(await loadConfig(root), { root, dev: true }));
  server = Bun.serve({ port: 0, fetch: (request) => app.handle(request) });
  base = `http://127.0.0.1:${String(server.port)}`;
  browser = await launchBrowser();
});
afterAll(async () => {
  await browser.close();
  await server.stop(true);
  rmSync(files, { recursive: true, force: true });
});
afterEach(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  contexts = [];
});

async function open(path: string, javaScript: boolean): Promise<Page> {
  const context = await browser.newContext({ javaScriptEnabled: javaScript });
  contexts.push(context);
  const page = await context.newPage();
  await page.goto(`${base}${path}`, { waitUntil: loadState(javaScript) });
  return page;
}

/** A file on disk for the file chooser. */
function file(name: string, bytes: Uint8Array | string): string {
  const path = join(files, name);
  writeFileSync(path, bytes);
  return path;
}

/** Retries `fn` until the matcher passes, for five seconds. */
const poll = <T>(fn: () => Promise<T> | T) => expect.poll(fn, { timeout: 5000 });

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array<number>(64).fill(0)]);

describe.each([
  ["without JavaScript", false],
  ["with JavaScript", true],
] as const)("the contact form %s", (_label, javaScript) => {
  test("refuses with a message beside each field and keeps what was typed", async () => {
    const page = await open("/contact", javaScript);
    await page.fill("#contact-name", "Ada");
    await page.fill("#contact-email", "not-an-email");
    await page.fill("#contact-message", "Hi");
    await page.click("button[type=submit]");
    await poll(() => page.textContent("#contact-email-error")).toBe("Enter an email address like ada@example.com.");
    expect(await page.locator("#contact-message-error").textContent()).toBe(
      "Tell us a little more: at least 10 characters.",
    );
    expect(await page.locator("#contact-name-error").textContent()).toBe("");
    expect(await page.getAttribute("#contact-email", "aria-invalid")).toBe("true");
    expect(await page.getAttribute("#contact-name", "aria-invalid")).toBeNull();
    expect(await page.inputValue("#contact-name")).toBe("Ada");
    expect(await page.inputValue("#contact-email")).toBe("not-an-email");
  });

  test("sends a valid message", async () => {
    const page = await open("/contact", javaScript);
    const before = received().length;
    await page.fill("#contact-name", "Grace");
    await page.fill("#contact-email", "grace@example.com");
    await page.fill("#contact-message", "Hello from the browser tests.");
    await page.click("button[type=submit]");
    await poll(() => page.textContent("[role=status]")).toBe("Thank you. Your message was sent.");
    expect(received().length).toBe(before + 1);
    expect(received().at(-1)?.email).toBe("grace@example.com");
  });
});

async function signedIn(javaScript: boolean): Promise<Page> {
  const page = await open("/login", javaScript);
  await page.fill("input[name=email]", "ada@example.com");
  await page.fill("input[name=password]", "demo-password");
  await page.click("button[type=submit]");
  await page.waitForURL(`${base}/users/me`, { waitUntil: loadState(javaScript) });
  return page;
}

describe.each([
  ["without JavaScript", false],
  ["with JavaScript", true],
] as const)("the avatar upload %s", (_label, javaScript) => {
  test("stores a PNG and shows it", async () => {
    const page = await signedIn(javaScript);
    await page.setInputFiles("#avatar-file", file("me.png", PNG));
    if (javaScript) {
      // The file uploads as soon as it is chosen; the bar reaches its end before the action is sent.
      await poll(() => page.evaluate(() => document.querySelector<HTMLProgressElement>("progress")?.value)).toBe(
        PNG.byteLength,
      );
    }
    // Another test may have set an avatar already: wait for a new one.
    const before = await page
      .locator("#avatar")
      .getAttribute("src", { timeout: 100 })
      .catch(() => null);
    await page.click("form[action='/api/avatar'] button[type=submit]");
    await poll(() =>
      page
        .locator("#avatar")
        .getAttribute("src", { timeout: 100 })
        .catch(() => null),
    ).not.toBe(before);
    const src = (await page.getAttribute("#avatar", "src")) ?? "";
    const response = await page.request.get(`${base}${src}`);
    expect(response.headers()["content-type"]).toBe("image/png");
    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
    expect(await page.textContent("#avatar-error")).toBe("");
  });

  test("refuses a file that is too large", async () => {
    const page = await signedIn(javaScript);
    await page.setInputFiles(
      "#avatar-file",
      file("big.png", new Uint8Array([...PNG, ...new Uint8Array(1.5 * 1024 * 1024)])),
    );
    await page.click("form[action='/api/avatar'] button[type=submit]");
    await poll(() => page.textContent("#avatar-error")).toBe("Choose a file smaller than 1 MB.");
    expect(await page.getAttribute("#avatar-file", "aria-invalid")).toBe("true");
  });

  test("refuses a page renamed to .png", async () => {
    const page = await signedIn(javaScript);
    await page.setInputFiles("#avatar-file", file("cat.png", "<html><script>alert(1)</script></html>"));
    await page.click("form[action='/api/avatar'] button[type=submit]");
    await poll(() => page.textContent("#avatar-error")).toBe("Choose a file of type PNG, JPEG, WEBP.");
  });
});
