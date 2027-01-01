/**
 * The blog API example in Chromium (decisions 0600 to 0609): two signed-in users in two browser contexts see the
 * live list of posts; when one creates a post through the blueprint API, the other's list updates without a
 * reload. A draft, which the policy hides, does not appear.
 *
 * Run with `bun test ./examples/blog-api/test/blog-api.e2e.ts` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser } from "../../../packages/whippet/test/e2e-browser.ts";
import { startBlog, type BlogServer } from "./server";

setDefaultTimeout(30_000);

/** Retries `fn` until the matcher passes; five seconds, because a cold Chromium can be slow on CI. */
const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });

let browser: Browser;
let server: BlogServer;
let contexts: BrowserContext[];
let users = 0;

beforeAll(async () => {
  browser = await launchBrowser();
  server = await startBlog();
});

afterAll(async () => {
  await browser.close();
  await server.stop();
});

beforeEach(() => {
  server.reset();
  contexts = [];
});

afterEach(async () => {
  for (const context of contexts) await context.close();
});

/** A new user, signed up in their own context, on the posts page with its push stream open. */
async function user(name: string): Promise<{ page: Page }> {
  const context = await browser.newContext();
  contexts.push(context);
  users += 1;
  const signedUp = await context.request.post(`${server.url}auth/sign-up`, {
    form: { name, email: `${name.toLowerCase()}${String(users)}@example.com`, password: "correct horse battery" },
    headers: { origin: server.url.slice(0, -1) },
    maxRedirects: 0,
  });
  expect(signedUp.status()).toBe(303);
  const page = await context.newPage();
  const opened = page.waitForResponse((response) => response.url().endsWith("/_whippet/events"));
  await page.goto(server.url);
  await opened;
  return { page };
}

/** Creates a post through the blueprint API from the page, as the browser's own code would. */
function createPost(
  page: Page,
  body: Record<string, string>,
): Promise<{ status: number; json: Record<string, unknown> }> {
  return page.evaluate(async (value) => {
    const response = await fetch("/api/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(value),
    });
    // The body is the created row, a JSON object.
    return { status: response.status, json: (await response.json()) as Record<string, unknown> };
  }, body);
}

describe("a live list over a blueprint API", () => {
  test("a post created by one user appears in the other's list without a reload", async () => {
    const ada = await user("Ada");
    const bob = await user("Bob");
    expect(await ada.page.locator("#no-posts").count()).toBe(1);
    const created = await createPost(bob.page, { title: "Hello from Bob", status: "published" });
    expect(created.status).toBe(201);
    expect(created.json.authorName).toBe("Bob");
    await poll(() => ada.page.locator("#posts li").first().textContent()).toContain("Hello from Bob");
    await poll(() => bob.page.locator("#post-count").textContent()).toBe("1 post");
    // Ada never reloaded: the same document updated.
    expect(await ada.page.evaluate(() => performance.getEntriesByType("navigation").length)).toBe(1);
  });

  test("a draft is not listed, and the API refuses fields the client may not set", async () => {
    const ada = await user("Ada");
    const bob = await user("Bob");
    const draft = await createPost(bob.page, { title: "Secret draft", status: "draft" });
    expect(draft.status).toBe(201);
    const sneaky = await createPost(bob.page, { title: "Forged", authorId: "someone-else" });
    expect(sneaky.status).toBe(422);
    await createPost(bob.page, { title: "Public one", status: "published" });
    await poll(() => ada.page.locator("#posts").textContent()).toContain("Public one");
    expect(await ada.page.locator("#posts").textContent()).not.toContain("Secret draft");
    const shown = await ada.page.evaluate(
      async (id) => (await fetch(`/api/posts/${String(id)}`)).status,
      draft.json.id,
    );
    expect(shown).toBe(404);
  });
});
