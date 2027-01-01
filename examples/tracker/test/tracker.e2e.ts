/**
 * The tracker's main journeys in a real browser: accounts with email confirmation and password reset, teams and
 * roles, issues edited live in two browsers, Markdown comments with a file, notifications through jobs, search and
 * filters, the command menu, the streamed dashboard, dark mode and German.
 *
 * Run with `bun test ./examples/tracker/test/tracker.e2e.ts`. `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in
 * another browser (decision 0845).
 */
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { accountsSettled } from "whippet-lang/accounts";
import { runTask } from "whippet-lang/app";
import { mailer } from "whippet-lang/email";
import { launchBrowser, pressMod, recordViolations } from "../../../packages/whippet/test/e2e-browser.ts";
import { startTracker, type TrackerServer } from "./server";

setDefaultTimeout(60_000);

const PASSWORD = "correct horse battery";

/** Retries `fn` until the matcher passes. */
const poll = <T>(fn: () => T | Promise<T>) => expect.poll(fn, { timeout: 8000 });

let browser: Browser;
let server: TrackerServer;
let contexts: BrowserContext[] = [];
const violations: string[] = [];

beforeAll(async () => {
  server = await startTracker();
  browser = await launchBrowser();
});

afterAll(async () => {
  await browser.close();
  await server.stop();
});

afterEach(async () => {
  for (const context of contexts) await context.close();
  contexts = [];
  // No page of the tracker breaks its Content Security Policy.
  expect(violations.splice(0)).toEqual([]);
});

const url = (path: string): string => new URL(path, server.url).href;

/** A new visitor with no cookies; browser errors fail the test. */
async function visitor(): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
  const context = await browser.newContext();
  await recordViolations(context, (text) => violations.push(text));
  contexts.push(context);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return { context, page, errors };
}

/** Signs in through the sign-in page, as a person would. */
async function signIn(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto(url("/login"));
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((address) => !address.pathname.startsWith("/login"));
}

/** Presses an accounts form's button and waits for the page its post redirects to, which shows a notice. */
async function submit(page: Page, name: string | RegExp): Promise<void> {
  await page.getByRole("button", { name }).click();
  await page.waitForURL(/[?&]notice=/);
}

/** The link in the last email to `address`. */
async function linkTo(address: string, subject: RegExp): Promise<string> {
  await accountsSettled();
  const message = mailer().outbox?.last(address)?.message;
  expect(message?.subject).toMatch(subject);
  const link = /href="([^"]+)"/.exec(message?.html ?? "")?.[1];
  if (link === undefined) throw new Error(`No link in the email to ${address}.`);
  // Links use site.url; the test server listens elsewhere.
  const found = new URL(link.replaceAll("&amp;", "&"));
  return url(found.pathname + found.search);
}

describe("accounts", () => {
  test("sign up, confirm the address from the email, then sign in", async () => {
    const { page, errors } = await visitor();
    await page.goto(url("/signup"));
    await page.getByLabel("Name").fill("Hedy Test");
    await page.getByLabel("Email").fill("hedy@example.com");
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await submit(page, /sign up|create account/i);
    await page.goto(await linkTo("hedy@example.com", /confirm/i));
    await signIn(page, "hedy@example.com");
    await page.getByRole("heading", { name: "Your teams" }).waitFor();
    await page.getByText("You are not in a team yet.").waitFor();
    expect(errors).toEqual([]);
  });

  test("a forgotten password is reset through the emailed link", async () => {
    const { page } = await visitor();
    await page.goto(url("/auth/forgot-password"));
    await page.getByLabel("Email").fill("hedy@example.com");
    await submit(page, "Email me a link");
    await page.goto(await linkTo("hedy@example.com", /reset/i));
    await page.getByLabel("New password").fill("a brand new passphrase");
    // The link proved the address: saving signs in at once. The viewer test signs in with the new password.
    await page.getByRole("button", { name: "Save the new password" }).click();
    await page.getByRole("heading", { name: "Your teams" }).waitFor();
  });
});

/** A seeded person, signed in, on `path`, with the page's push stream open when it has live components. */
// Each person signs in once and later tests reuse the cookies: the accounts rate limit allows ten sign-ins per
// client in 15 minutes, and every browser here is the same client.
const sessions = new Map<string, Awaited<ReturnType<BrowserContext["storageState"]>>>();

async function as(email: string, path: string, password = PASSWORD): Promise<{ page: Page; errors: string[] }> {
  const saved = sessions.get(email);
  const context = await browser.newContext(saved === undefined ? {} : { storageState: saved });
  await recordViolations(context, (text) => violations.push(text));
  contexts.push(context);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  if (saved === undefined) {
    await signIn(page, email, password);
    sessions.set(email, await context.storageState());
  }
  const stream = page.waitForResponse((response) => response.url().endsWith("/_whippet/events"), { timeout: 10_000 });
  await page.goto(url(path));
  await stream.catch(() => undefined);
  return { page, errors };
}

const text = (page: Page, selector: string) => page.locator(selector).first().innerText();

describe("issues", () => {
  test("two browsers see each other's edits, comments and closing live", async () => {
    const ada = await as("ada@example.com", "/issues/WEB-1");
    const grace = await as("grace@example.com", "/issues/WEB-1");

    await grace.page.getByRole("button", { name: "Edit" }).click();
    await grace.page.getByLabel("Title").fill("Live title from Grace");
    await grace.page.getByRole("button", { name: "Save" }).click();
    await poll(() => text(ada.page, "#issue-title")).toContain("Live title from Grace");

    const markdown = 'Looks **fine** to me <img src=x onerror="alert(1)"> [x](javascript:alert(1))';
    await ada.page.getByLabel("Write a comment").fill(markdown);
    await ada.page.getByRole("button", { name: "Comment", exact: true }).click();
    const comment = grace.page.locator("#comments li").filter({ hasText: "Looks" });
    await poll(() => comment.count()).toBe(1);
    expect(await comment.locator("strong").filter({ hasText: "fine" }).count()).toBe(1);
    expect(await comment.locator("img").count()).toBe(0);
    expect(await comment.innerText()).toContain('<img src=x onerror="alert(1)">');
    expect(await comment.locator("a").filter({ hasText: "x" }).getAttribute("href")).toBe(
      "about:invalid#whippet-unsafe-url",
    );

    await ada.page.getByRole("button", { name: "Close issue" }).click();
    // Optimistic: the status changes before the server answers, then stays.
    await poll(() => text(ada.page, "#issue-status")).toBe("Closed");
    await poll(() => text(grace.page, "#issue-status")).toBe("Closed");
    await ada.page.getByRole("button", { name: "Reopen issue" }).click();
    await poll(() => text(grace.page, "#issue-status")).toBe("Open");
    expect([...ada.errors, ...grace.errors]).toEqual([]);
  });

  test("a comment carries a file, served only to the team", async () => {
    const grace = await as("grace@example.com", "/issues/WEB-2");
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    await grace.page
      .getByLabel(/Attach a file/)
      .setInputFiles({ name: "screenshot.png", mimeType: "image/png", buffer: png });
    await grace.page.getByLabel("Write a comment").fill("Screenshot attached.");
    await grace.page.getByRole("button", { name: "Comment", exact: true }).click();
    const link = grace.page.getByRole("link", { name: "Attachment: screenshot.png" });
    await link.waitFor();
    const href = (await link.getAttribute("href")) ?? "";
    const own = await grace.page.request.get(url(href));
    expect(own.status()).toBe(200);
    expect(own.headers()["content-type"]).toBe("image/png");
    expect(own.headers()["x-content-type-options"]).toBe("nosniff");
    const { context: stranger } = await visitor();
    expect((await stranger.request.get(url(href))).status()).not.toBe(200);
  });

  test("assigning and mentioning reach people by email and in their inbox", async () => {
    const grace = await as("grace@example.com", "/");
    const ada = await as("ada@example.com", "/projects/WEB/new");
    await ada.page.getByLabel("Title").fill("Fix the footer links");
    await ada.page.getByLabel("Description").fill("The footer links 404. @linus can you check the copy?");
    await ada.page.getByLabel("Assignee").selectOption({ label: "Grace Demo" });
    await ada.page.getByRole("button", { name: "New issue" }).click();
    await ada.page.waitForURL(/\/issues\/WEB-\d+$/);
    const reference = new URL(ada.page.url()).pathname.split("/").pop() ?? "";
    await ada.page.getByRole("heading", { name: /Fix the footer links/ }).waitFor();

    await server.runJobs();
    const outbox = mailer().outbox;
    expect(outbox?.last("grace@example.com")?.message.subject).toBe(`Ada Demo assigned you ${reference}`);
    expect(outbox?.last("linus@example.com")?.message.subject).toBe(`Ada Demo mentioned you in ${reference}`);
    // The unread count in Grace's header renders again through the push stream.
    await poll(() => grace.page.locator("#inbox-count").count()).toBe(1);
    await grace.page.getByRole("link", { name: /unread notification/ }).click();
    await grace.page.getByRole("link", { name: `Ada Demo assigned you ${reference}` }).waitFor();
  });

  test("search, filters, pages and the keyboard", async () => {
    const { page } = await as("ada@example.com", "/projects/WEB");
    const count = () => text(page, "#issue-count");
    const first = await count();
    expect(first).toMatch(/^\d+ issues$/);
    await page.getByRole("button", { name: "Next" }).click();
    await poll(() => page.getByText(/^Page 2 of/).count()).toBe(1);

    await page.keyboard.press("/");
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe("issue-search");
    await page.keyboard.type("#3");
    await poll(() => page.locator("#issues li").count()).toBe(1);
    await page.locator("#issue-search").fill("");
    await page.getByLabel("Status").selectOption("closed");
    await poll(count).not.toBe(first);
    await page.getByLabel("Label", { exact: true }).selectOption({ index: 1 });
    const label = await page.locator("#issue-label option").nth(1).innerText();
    await poll(() => page.locator("#issues li").first().innerText()).toMatch(new RegExp(`${label}|No issues match`));

    await pressMod(page, "k");
    await page.locator("dialog[open] input").fill("Public API");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/projects\/API$/);
  });

  test("a viewer reads and comments but cannot edit, and the API agrees", async () => {
    const linus = await as("linus@example.com", "/issues/WEB-3");
    await linus.page.getByText("You can read and comment on this issue.").waitFor();
    expect(await linus.page.getByRole("button", { name: "Edit" }).count()).toBe(0);
    await linus.page.getByLabel("Write a comment").fill("Reading along.");
    await linus.page.getByRole("button", { name: "Comment", exact: true }).click();
    await poll(() => linus.page.locator("#comments li").filter({ hasText: "Reading along." }).count()).toBe(1);

    const listed = await linus.page.request.get(url("/api/issues?projectId=1&perPage=5"));
    expect(listed.status()).toBe(200);
    const page = (await listed.json()) as { rows: { id: number }[]; total: number };
    expect(page.total).toBeGreaterThan(5);
    const id = page.rows[0]?.id ?? 0;
    const origin = server.url.slice(0, -1);
    const patch = { headers: { "content-type": "application/json", origin }, data: { title: "Viewer edit" } };
    expect((await linus.page.request.patch(url(`/api/issues/${String(id)}`), patch)).status()).toBe(403);
    const { page: ada } = await as("ada@example.com", "/");
    const allowed = await ada.request.patch(url(`/api/issues/${String(id)}`), { ...patch, data: { priority: "high" } });
    expect(allowed.status()).toBe(200);
    const stranger = await as("hedy@example.com", "/", "a brand new passphrase");
    expect(((await (await stranger.page.request.get(url("/api/issues"))).json()) as { total: number }).total).toBe(0);
  });
});

describe("the rest of the app", () => {
  test("labels are managed in a dialog and offered as a filter at once", async () => {
    const { page } = await as("grace@example.com", "/projects/API");
    await page.getByRole("button", { name: "Labels" }).click();
    const dialog = page.getByRole("dialog", { name: "Labels" });
    await dialog.waitFor();
    await dialog.getByLabel("Label name").fill("urgent");
    await dialog.getByRole("button", { name: "Add label" }).click();
    await poll(() => dialog.getByText("urgent", { exact: true }).count()).toBe(1);
    await page.keyboard.press("Escape");
    await poll(() => dialog.isVisible()).toBe(false);
    await poll(() => page.locator("#issue-label option").allInnerTexts()).toContain("urgent");
  });

  test("the weekly digest emails each person their open issues", async () => {
    await runTask("digest");
    const digest = mailer().outbox?.last("grace@example.com")?.message;
    expect(digest?.subject).toBe("Your week in Tracker");
    expect(digest?.html).toContain("/issues/WEB-");
  });

  test("the dashboard streams its slow numbers", async () => {
    const { page } = await as("ada@example.com", "/");
    const response = await page.goto(url("/dashboard"));
    expect(response?.headers()["x-whippet-stream"]).toBeDefined();
    await page.locator("#stat-open").waitFor();
    await page.locator("#table-projects").waitFor();
    await page.locator("#table-priorities").waitFor();
    await page.locator("#table-people").waitFor();
    expect(await page.locator("#table-projects tbody tr").count()).toBeGreaterThan(0);
  });

  test("an owner creates a team and adds a member, who sees it", async () => {
    const ada = await as("ada@example.com", "/");
    await ada.page.getByLabel("Name").fill("Night Shift");
    await ada.page.getByLabel("Address").fill("night-shift");
    await ada.page.getByRole("button", { name: "Create team" }).click();
    await ada.page.waitForURL(/\/teams\/night-shift$/);
    await ada.page.getByLabel("Email").fill("grace@example.com");
    await ada.page.getByLabel("Role", { exact: true }).last().selectOption("viewer");
    await ada.page.getByRole("button", { name: "Add member" }).click();
    await poll(() => ada.page.locator("#members li").count()).toBe(2);
    await ada.page.getByLabel("Key").fill("NS");
    await ada.page.getByLabel("Project name").fill("Night operations");
    await ada.page.getByRole("button", { name: "Create project" }).click();
    await ada.page.waitForURL(/\/projects\/NS$/);

    const grace = await as("grace@example.com", "/");
    await grace.page.getByRole("link", { name: "Night Shift" }).waitFor();
    // A viewer of the new team cannot file issues in it.
    expect((await grace.page.goto(url("/projects/NS/new")))?.status()).toBe(403);
  });

  test("dark mode from the account menu, and the pages in German", async () => {
    const { page } = await as("ada@example.com", "/");
    await page.getByRole("button", { name: "Ada Demo" }).click();
    await page.getByRole("menuitem", { name: "Theme" }).click();
    await page.getByRole("menuitem", { name: "Dark" }).click();
    await poll(() => page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true);
    await page.getByRole("link", { name: "DE", exact: true }).click();
    await page.getByRole("heading", { name: "Deine Teams" }).waitFor();
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("de");
    const headers = (await page.request.get(url("/de"))).headers();
    expect(headers["content-security-policy"]).toContain("script-src 'self'");
  });
});
