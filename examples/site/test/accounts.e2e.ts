/**
 * The accounts system in Chromium (decisions 0560 to 0569), with JavaScript on and off: sign up, confirm the address
 * from the test outbox, sign out and in with "remember me", reset the password, create an API token and use it,
 * and sign out everywhere. The ready pages pass axe.
 *
 * Run with `bun test ./examples/site/test/accounts.e2e.ts` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845). Navigations without
 * JavaScript wait for `domcontentloaded`, not `load` (decision 0868).
 */
import AxeBuilder from "@axe-core/playwright";
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser, loadState } from "../../../packages/whippet/test/e2e-browser.ts";
import { accountsSettled } from "whippet-lang/accounts";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";
import { mailer } from "whippet-lang/email";
import extendApp from "../app/server";

setDefaultTimeout(60_000);

Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
const root = join(import.meta.dir, "..");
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
});
afterEach(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  contexts = [];
});

/** Pages opened without JavaScript. */
const withoutJavaScript = new WeakSet<Page>();

/** What a navigation of `page` waits for: not `load` without JavaScript, which WebKit may never fire (0868). */
const until = (page: Page): { waitUntil: "load" | "domcontentloaded" } => ({
  waitUntil: loadState(!withoutJavaScript.has(page)),
});

async function open(path: string, javaScript: boolean): Promise<Page> {
  const context = await browser.newContext({ javaScriptEnabled: javaScript });
  contexts.push(context);
  const page = await context.newPage();
  if (!javaScript) withoutJavaScript.add(page);
  await page.goto(`${base}${path}`, until(page));
  return page;
}

/** The path and query of the link in the last email to `address`. */
async function emailedLink(address: string): Promise<string> {
  await accountsSettled();
  const text = mailer().outbox?.last(address)?.message.text ?? "";
  const link = /https?:\/\/[^\s)]+/.exec(text)?.[0];
  if (link === undefined) throw new Error(`No link in the last email to ${address}.`);
  const url = new URL(link);
  return url.pathname + url.search;
}

async function signIn(page: Page, email: string, password: string, remember = false): Promise<void> {
  await page.goto(`${base}/login`, until(page));
  await page.fill("#sign-in-email", email);
  await page.fill("#sign-in-password", password);
  if (remember) await page.check("input[name=remember]");
  await page.click("form[action='/login'] button[type=submit]");
  await page.waitForURL(`${base}/users/me`, until(page));
}

async function axe(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return results.violations.flatMap((violation) =>
    violation.nodes.map((node) => `${violation.id}: ${node.target.join(" ")}`),
  );
}

describe.each([
  ["without JavaScript", false],
  ["with JavaScript", true],
] as const)("an account %s", (label, javaScript) => {
  const email = `e2e-${javaScript ? "js" : "nojs"}@example.com`;
  const password = "correct horse battery";
  const fresh = "a brand new password";

  test("goes from sign-up to signing out everywhere", async () => {
    const page = await open("/auth/sign-up", javaScript);
    await page.fill("#sign-up-name", `Tester ${label}`);
    await page.fill("#sign-up-email", email);
    await page.fill("#sign-up-password", password);
    await page.click("button[type=submit]");
    await page.waitForURL(`${base}/`, until(page));
    expect(await page.textContent("header")).toContain(`Tester ${label}`);

    // Confirm the address from the outbox.
    await page.goto(`${base}${await emailedLink(email)}`, until(page));
    await page.waitForURL(`${base}/auth/settings?notice=email-verified`, until(page));
    expect(await page.textContent("[role=status]")).toBe("Your email address is confirmed.");

    // Sign out, then in again with "remember me"; the device stays signed in without its session.
    await page.goto(`${base}/users/me`, until(page));
    await page.click("form[action='/logout'] button");
    await page.waitForURL(`${base}/`, until(page));
    await signIn(page, email, password, true);
    await page.context().clearCookies({ name: "whippet_session" });
    await page.goto(`${base}/users/me`, until(page));
    expect(page.url()).toBe(`${base}/users/me`);

    // Reset the password from the emailed link.
    await page.click("form[action='/logout'] button");
    await page.goto(`${base}/auth/forgot-password`, until(page));
    await page.fill("#forgot-email", email);
    await page.click("button[type=submit]");
    await page.waitForURL(`${base}/auth/forgot-password?notice=reset-sent`, until(page));
    await page.goto(`${base}${await emailedLink(email)}`, until(page));
    await page.fill("#reset-password", fresh);
    await page.click("button[type=submit]");
    await page.waitForURL(`${base}/users/me`, until(page));

    // A personal API token, shown once, works as Bearer.
    await page.goto(`${base}/auth/settings`, until(page));
    await page.fill("#token-name", "e2e");
    await page.click("form[action='/auth/settings/tokens'] button[type=submit]");
    await page.waitForURL(`${base}/auth/settings`, until(page));
    const token = (await page.textContent(".auth-secret")) ?? "";
    expect(token).toMatch(/^whp_[\w-]{43}$/);
    const whoami = await fetch(`${base}/api/whoami`, { headers: { authorization: `Bearer ${token}` } });
    expect(await whoami.json()).toEqual({ name: `Tester ${label}`, email });

    // Signing out everywhere ends the other device's session too.
    const laptop = await open("/login", javaScript);
    await signIn(laptop, email, fresh);
    await page.click("form[action='/auth/settings/sign-out-everywhere'] button");
    await page.waitForURL(`${base}/login?notice=signed-out-everywhere`, until(page));
    await laptop.goto(`${base}/users/me`, until(laptop));
    expect(laptop.url()).toBe(`${base}/login`);
  });

  test("shows one message for a wrong password and keeps the address", async () => {
    const page = await open("/login", javaScript);
    await page.fill("#sign-in-email", "ada@example.com");
    await page.fill("#sign-in-password", "not the password");
    await page.click("form[action='/login'] button[type=submit]");
    await expect.poll(() => page.textContent("[role=alert]"), { timeout: 5000 }).toBe("Wrong email or password.");
    expect(await page.inputValue("#sign-in-email")).toBe("ada@example.com");
  });
});

test("the ready pages pass axe", async () => {
  const page = await open("/login", true);
  expect(await axe(page)).toEqual([]);
  for (const path of ["/auth/sign-up", "/auth/forgot-password"]) {
    await page.goto(`${base}${path}`);
    expect(await axe(page)).toEqual([]);
  }
  await signIn(page, "grace@example.com", "demo-password");
  await page.goto(`${base}/auth/settings`);
  expect(await axe(page)).toEqual([]);
});
