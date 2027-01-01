/**
 * The playground in Chromium (decision 0337): typing updates the HTML, syntax tree and generated code; errors show
 * with their code frames; the preview renders inside a sandboxed frame that cannot reach the playground; a template
 * over the size limit and a burst of requests are refused. Served the way `whippet dev` builds it (`createApp`).
 *
 * Run with `bun run e2e` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import AxeBuilder from "@axe-core/playwright";
import { afterAll, beforeAll, beforeEach, afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser, recordViolations } from "../../../packages/whippet/test/e2e-browser.ts";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";

setDefaultTimeout(30_000);

const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });
const root = join(import.meta.dir, "..");

let browser: Browser;
let server: ReturnType<typeof Bun.serve>;
let context: BrowserContext;
let page: Page;
/** Content Security Policy violations the playground's own page reported. */
let violations: string[];

beforeAll(async () => {
  const app = await createApp(await loadConfig(root), { root, dev: true });
  server = Bun.serve({ port: 0, fetch: (request) => app.handle(request) });
  browser = await launchBrowser();
});

afterAll(async () => {
  await browser.close();
  await server.stop(true);
});

beforeEach(async () => {
  context = await browser.newContext();
  violations = [];
  await recordViolations(context, (text) => violations.push(text));
  page = await context.newPage();
  await page.goto(server.url.href);
});

afterEach(async () => {
  await context.close();
});

const source = () => page.getByLabel("Edit the template.");
const preview = () => page.frameLocator('iframe[title="Rendered HTML"]');

test("the default template renders in the sandboxed frame", async () => {
  await poll(() => preview().locator("#source").textContent()).toBe(
    '<h1>Hello world!</h1><ul class="fruits"><li>apple</li><li>pear</li></ul>',
  );
  expect(await preview().locator("#view h1").textContent()).toBe("Hello world!");
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations.map((violation) => violation.id)).toEqual([]);
  expect(violations).toEqual([]);
});

test("typing updates the HTML, the syntax tree and the generated code", async () => {
  await source().fill("p.note Two is {1 + 1}");
  await poll(() => preview().locator("#source").textContent()).toBe('<p class="note">Two is 2</p>');
  await page.getByRole("button", { name: "Syntax tree" }).click();
  expect(await page.locator("#tree").textContent()).toContain('Element name="p" classes=[note]');
  await page.getByRole("button", { name: "Generated code" }).click();
  expect(await page.locator("#code").textContent()).toContain("$w.escape((1 + 1))");
  expect(await page.getByRole("button", { name: "Generated code" }).getAttribute("aria-pressed")).toBe("true");
});

test("errors show the compiler's message and code frame", async () => {
  await source().fill("ul\n\tli One");
  await poll(() => page.getByLabel("Compiler messages").textContent()).toContain("WHIP1001");
  expect(await page.getByText("Fix the errors to see the HTML.").isVisible()).toBe(true);
});

test("the frame has an opaque origin: the template cannot read the playground", async () => {
  await source().fill(
    'p {(() => { try { return String(window.parent.document.title) } catch { return "blocked" } })()}',
  );
  await poll(() => preview().locator("#source").textContent()).toBe("<p>blocked</p>");
});

test("a template over 8000 characters is refused by the schema, and the last result stays", async () => {
  await poll(() => preview().locator("#source").textContent()).toContain("Hello world!");
  const refused = page.waitForResponse((response) => response.url().endsWith("/_whippet") && response.status() === 422);
  await source().fill(`p ${"x".repeat(8100)}`);
  await refused;
  expect(await preview().locator("#source").textContent()).toContain("Hello world!");
});

test("a burst of actions is rate limited with 429", async () => {
  // The same request the runtime sends, replayed from the page: same origin, a valid snapshot.
  const statuses = await page.evaluate(async () => {
    const root = document.querySelector("[data-whippet]");
    const snapshot = root?.getAttribute("data-whippet") ?? "";
    const send = () =>
      fetch("/_whippet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ snapshot, bindings: {}, action: "compile", args: [] }),
      }).then((response) => response.status);
    return Promise.all(Array.from({ length: 60 }, send));
  });
  expect(statuses).toContain(429);
  expect(statuses.filter((status) => status === 200).length).toBeLessThanOrEqual(40);
});
