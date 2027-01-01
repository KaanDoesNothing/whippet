/**
 * The browser every e2e suite drives (decision 0845). `WHIPPET_E2E_BROWSER` picks Playwright's Chromium (the
 * default), Firefox or WebKit, so CI runs the same suites in the three engines:
 *
 * ```bash
 * WHIPPET_E2E_BROWSER=firefox bun run e2e
 * ```
 *
 * Install the browser once with `bunx playwright install firefox` (or `webkit`).
 */
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type BrowserType,
  type LaunchOptions,
  type Locator,
  type Page,
} from "playwright";

/** The engines the e2e suites run in. */
export type E2eBrowserName = "chromium" | "firefox" | "webkit";

const browserTypes: Record<E2eBrowserName, BrowserType> = { chromium, firefox, webkit };

/**
 * Reads `WHIPPET_E2E_BROWSER`, defaulting to Chromium, and rejects anything else so a typo does not quietly test
 * Chromium again.
 *
 * @example
 * ```ts
 * if (e2eBrowserName() === "webkit") console.log("Safari's engine");
 * ```
 */
export function e2eBrowserName(value = process.env.WHIPPET_E2E_BROWSER): E2eBrowserName {
  if (value === undefined || value === "") return "chromium";
  if (value === "chromium" || value === "firefox" || value === "webkit") return value;
  throw new Error(`WHIPPET_E2E_BROWSER must be chromium, firefox or webkit, not "${value}". Unset it to use Chromium.`);
}

/**
 * Launches the chosen browser.
 *
 * @example
 * ```ts
 * const browser = await launchBrowser();
 * const page = await browser.newPage();
 * ```
 */
export function launchBrowser(options?: LaunchOptions): Promise<Browser> {
  return browserTypes[e2eBrowserName()].launch(options);
}

/**
 * Calls `report` with every Content Security Policy violation a page of `context` meets, from the
 * `securitypolicyviolation` event. Each browser words its console message differently, so matching Chromium's
 * wording checked nothing in Firefox (decision 0845).
 *
 * @example
 * ```ts
 * const violations: string[] = [];
 * await recordViolations(context, (text) => violations.push(text));
 * ```
 */
export async function recordViolations(context: BrowserContext, report: (text: string) => void): Promise<void> {
  await context.exposeFunction("whippetE2eViolation", report);
  await context.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      // Exposed above; the promise it returns needs no waiting for.
      const send: unknown = Reflect.get(window, "whippetE2eViolation");
      if (typeof send === "function") Reflect.apply(send, window, [`${event.violatedDirective} ${event.blockedURI}`]);
    });
  });
}

/**
 * The load state a navigation waits for, as `waitUntil` of `goto` and `waitForURL`: `load` in a context with
 * JavaScript, `domcontentloaded` without it. WebKit with JavaScript off sometimes never fires `load` on a page whose
 * preloaded font it revalidates (a `304`), so waiting for `load` there hangs (decision 0868). Without JavaScript the
 * page is final once parsed: no script can change it after `domcontentloaded`.
 *
 * @example
 * ```ts
 * await page.goto(`${base}/login`, { waitUntil: loadState(javaScript) });
 * ```
 */
export function loadState(javaScript: boolean): "load" | "domcontentloaded" {
  return javaScript ? "load" : "domcontentloaded";
}

/**
 * Presses `mod+key` as the page reads `mod`: Cmd when the browser says it runs on an Apple platform, Ctrl elsewhere.
 * Playwright's WebKit says so on every system, as Safari would (decision 0845).
 *
 * @example
 * ```ts
 * await pressMod(page, "k"); // opens a command palette bound to mod+K
 * ```
 */
export async function pressMod(page: Page, key: string): Promise<void> {
  const apple = await page.evaluate(() => /Mac|iPhone|iPad|iPod/.test(navigator.userAgent));
  await page.keyboard.press(`${apple ? "Meta" : "Control"}+${key}`);
}

/**
 * Presses a button from the keyboard: focuses it, then Enter. Use it where a test checks focus afterwards. Safari
 * does not focus a button on click, so after a click there is no focus to give back (decision 0845).
 *
 * @example
 * ```ts
 * await pressFromKeyboard(page.locator("#open-dialog"));
 * ```
 */
export async function pressFromKeyboard(control: Locator): Promise<void> {
  await control.focus();
  await control.press("Enter");
}

/**
 * Whether the suites run in Playwright's WebKit on Windows. That port differs from Safari and from WebKit on Linux,
 * which CI runs, in ways no page can fix: its clipboard is not the system's, and some pages crash it. Checks that
 * only fail for those reasons are skipped there, nowhere else (decision 0845).
 *
 * @example
 * ```ts
 * if (!windowsWebKit()) expect(await pasted()).toBe(link);
 * ```
 */
export function windowsWebKit(): boolean {
  return process.platform === "win32" && e2eBrowserName() === "webkit";
}
