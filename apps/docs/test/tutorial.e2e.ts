/**
 * The tutorial's acceptance check (milestone 8: "a new user can finish the tutorial from an empty folder"): generate a
 * project with `create-whippet --local` into an empty temp folder, install it, copy in the files the tutorial has the
 * reader write (`src/samples/tutorial/app`, the same files the page shows), then `bun run check`, `bun run build`
 * and `bun run start`, and use the list in Chromium (decision 0331). The built app's pages are served with a strict
 * Content Security Policy (no `unsafe-eval`, no inline scripts or styles; decision 0363); a violation fails the test.
 *
 * Run with `bun run e2e` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import AxeBuilder from "@axe-core/playwright";
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser } from "playwright";
import { launchBrowser, recordViolations } from "../../../packages/whippet/test/e2e-browser.ts";
import { main } from "../../../packages/create-whippet/src/cli";

setDefaultTimeout(180_000);

const WHIPPET = join(import.meta.dir, "../../../packages/whippet");
const TUTORIAL = join(import.meta.dir, "../src/samples/tutorial");
const scratch = mkdtempSync(join(tmpdir(), "whippet-tutorial-"));
const root = join(scratch, "todo");
/** Scripts and styles only from the app: what a built Whippet app needs, with no `unsafe-eval` or `unsafe-inline`. */
const POLICY = "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'";

/** Runs a Bun command in the project and fails with its output when it does not exit with 0. */
async function bun(...command: string[]): Promise<string> {
  const child = Bun.spawn([process.execPath, ...command], {
    cwd: root,
    env: { ...process.env, NO_COLOR: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`bun ${command.join(" ")} exited with ${String(code)}\n${out}\n${err}`);
  return out + err;
}

function freePort(): number {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const port = probe.port;
  void probe.stop(true);
  if (port === undefined) throw new Error("No free port.");
  return port;
}

let browser: Browser;
let server: ReturnType<typeof Bun.spawn> | null = null;
let origin = "";

beforeAll(async () => {
  // Step 1: the starter, exactly as the tutorial runs it, but installed from Bun's cache.
  const code = await main(["todo", "--local", WHIPPET, "--yes", "--no-install"], {
    cwd: scratch,
    ask: null,
    stdout: () => undefined,
    stderr: (text) => {
      throw new Error(text);
    },
    run: () => Promise.resolve(0),
  });
  expect(code).toBe(0);
  await bun("install", "--prefer-offline", "--no-progress");
  // Steps 2 to 5 end with these files in app/.
  cpSync(join(TUTORIAL, "app"), join(root, "app"), { recursive: true });
  browser = await launchBrowser();
});

afterAll(async () => {
  server?.kill();
  await server?.exited;
  await browser.close();
  // A just-stopped server can hold a file for a moment on Windows; a leftover temp folder is harmless.
  await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
}, 60_000);

describe("the tutorial, from an empty folder", () => {
  test("step 6: check and build pass", async () => {
    expect(await bun("run", "check")).toContain("whippet check: no problems in 3 .whip files.");
    await bun("run", "build");
    const port = freePort();
    server = Bun.spawn([process.execPath, "node_modules/whippet-lang/src/cli.ts", "start", "--port", String(port)], {
      cwd: root,
      env: { ...process.env, HOST: "127.0.0.1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    origin = `http://127.0.0.1:${String(port)}`;
    for (let tries = 0; ; tries += 1) {
      try {
        await fetch(origin);
        break;
      } catch (error) {
        if (tries === 100) throw new Error("whippet start did not answer", { cause: error });
        await Bun.sleep(100);
      }
    }
  });

  test("the list adds, ticks off and removes tasks without reloading", async () => {
    const context = await browser.newContext();
    // Added on the way to the browser, so the generated project stays exactly as `create-whippet` makes it.
    await context.route(`${origin}/**`, async (route) => {
      if (route.request().resourceType() !== "document") {
        await route.continue();
        return;
      }
      const response = await route.fetch({ maxRedirects: 0 });
      await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": POLICY } });
    });
    const violations: string[] = [];
    await recordViolations(context, (text) => violations.push(text));
    const page = await context.newPage();
    const response = await page.goto(origin);
    expect(response?.headers()["content-security-policy"]).toBe(POLICY);
    // A marker on the window survives only if the page never reloads.
    await page.evaluate(() => Reflect.set(window, "sameDocument", true));
    const draft = page.getByLabel("New task");

    await draft.press("Enter");
    await expect.poll(() => page.getByRole("alert").allTextContents(), { timeout: 5000 }).toEqual(["Enter a task."]);

    await draft.fill("Buy milk");
    await draft.press("Enter");
    await draft.fill("Walk the dog");
    await page.getByRole("button", { name: "Add" }).click();
    const tasks = page.getByRole("list", { name: "Tasks" }).locator("label");
    await expect.poll(() => tasks.allTextContents(), { timeout: 5000 }).toEqual(["Buy milk", "Walk the dog"]);
    expect(await draft.inputValue()).toBe("");

    await page.getByRole("checkbox", { name: "Buy milk" }).check();
    await expect.poll(() => page.getByText("1 of 2 left").count(), { timeout: 5000 }).toBe(1);
    await page.getByRole("button", { name: "Remove Walk the dog" }).click();
    await expect.poll(() => tasks.allTextContents(), { timeout: 5000 }).toEqual(["Buy milk"]);

    expect(await page.evaluate((): unknown => Reflect.get(window, "sameDocument"))).toBe(true);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(axe.violations.map((violation) => violation.id)).toEqual([]);
    expect(violations).toEqual([]);
    await context.close();
  });
});
