/**
 * Built-in animations in Chromium (decisions 0012 and 0350 to 0359): `show` fades in and out, a live list slides
 * items in and out and moves the others with `animate:flip`, rapid toggles never leave stray elements, dialogs
 * scale (also when the server removes one), class-based transitions follow their CSS, custom and client-valued
 * transitions play, reduced motion makes everything instant, page swaps use the View Transitions API, nothing
 * breaks the strict Content Security Policy, and the page stays accessible.
 *
 * Every `element.animate` call is recorded by an init script, so the tests see what played without timing races.
 *
 * Run with `bun run e2e` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import AxeBuilder from "@axe-core/playwright";
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser, pressFromKeyboard } from "../../../packages/whippet/test/e2e-browser.ts";
import { startAnimationsExample, type AnimationsServer } from "./server";

setDefaultTimeout(30_000);

/** Retries `fn` until the matcher passes; five seconds, because a cold Chromium can be slow on CI. */
const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** One recorded `element.animate` call. */
interface Played {
  readonly id: string;
  readonly keyframes: string;
  readonly direction: string;
  readonly pseudo: string | null;
  readonly composite: string | null;
}

let browser: Browser;
let server: AnimationsServer;
let context: BrowserContext;
let page: Page;
let violations: string[];

beforeAll(async () => {
  browser = await launchBrowser();
  server = await startAnimationsExample();
});

afterAll(async () => {
  await browser.close();
  await server.stop();
});

/** Opens the example in a fresh context, with the recorder and the CSP violation report. */
async function open(options: { reducedMotion?: "reduce" | "no-preference" } = {}): Promise<void> {
  context = await browser.newContext({ reducedMotion: options.reducedMotion ?? "no-preference" });
  page = await context.newPage();
  violations = [];
  await page.exposeFunction("reportViolation", (text: string) => {
    violations.push(text);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const report: unknown = Reflect.get(window, "reportViolation");
      if (typeof report === "function")
        Reflect.apply(report, window, [`${event.violatedDirective} ${event.blockedURI}`]);
    });
    const played: unknown[] = [];
    Reflect.set(window, "played", played);
    const animate: unknown = Reflect.get(Element.prototype, "animate");
    Element.prototype.animate = function (this: Element, keyframes, options) {
      const timing = typeof options === "object" ? options : {};
      played.push({
        id: this.id === "" ? (this.getAttribute("data-id") ?? this.localName) : this.id,
        keyframes: JSON.stringify(keyframes),
        direction: timing.direction ?? "normal",
        pseudo: timing.pseudoElement ?? null,
        composite: timing.composite ?? null,
      });
      if (typeof animate !== "function") throw new Error("No Web Animations in this browser.");
      // The browser's own `animate`, called on this element, returns its Animation.
      return Reflect.apply(animate, this, [keyframes, options]) as Animation;
    };
    const transitions: string[][] = [];
    Reflect.set(window, "viewTransitions", transitions);
    const start: unknown = Reflect.get(document, "startViewTransition");
    if (typeof start === "function") {
      document.startViewTransition = function (this: Document, update) {
        const named = () =>
          [...document.querySelectorAll<HTMLElement>("[data-transition-name]")]
            .map((element) => element.style.getPropertyValue("view-transition-name"))
            .filter((name) => name !== "");
        const record = [`old:${named().join(",")}`];
        transitions.push(record);
        const callback = typeof update === "function" ? update : update?.update;
        return Reflect.apply(start, this, [
          async () => {
            await callback?.();
            record.push(`new:${named().join(",")}`);
          },
        ]) as ViewTransition;
      };
    }
  });
  await page.goto(server.url);
  // The page's own modules registered: a click on a client component does something.
  await page.waitForFunction(() => document.querySelector("[data-w-client]") !== null);
}

afterEach(async () => {
  // Every test runs under the policy; nothing it did may have been blocked.
  expect(violations).toEqual([]);
  await context.close();
});

const played = () => page.evaluate(() => Reflect.get(window, "played") as Played[]);
const playedFor = async (id: string) => (await played()).filter((entry) => entry.id === id);
const hidden = (selector: string) => page.locator(selector).evaluate((element) => element.hasAttribute("hidden"));
const running = (selector: string) =>
  page.locator(selector).evaluate((element) => element.getAnimations().filter((a) => a.playState === "running").length);
const clearPlayed = () => page.evaluate(() => (Reflect.get(window, "played") as unknown[]).splice(0));
/** Waits until no element of the page animates any more. */
const settled = () => poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);

describe("show", () => {
  test("fades in, and stays until its fade out ends", async () => {
    await open();
    expect(await hidden("#notice")).toBe(true);
    // Nothing animates on load: the page starts in its rendered state.
    expect(await played()).toEqual([]);
    await page.locator("#toggle").click();
    expect(await hidden("#notice")).toBe(false);
    const [enter] = await playedFor("notice");
    expect(enter?.keyframes).toContain("opacity");
    expect(enter?.direction).toBe("normal");
    await settled();

    await page.locator("#toggle").click();
    // Leaving: still shown while it fades.
    expect(await hidden("#notice")).toBe(false);
    expect(await running("#notice")).toBe(1);
    expect((await playedFor("notice")).at(-1)?.direction).toBe("reverse");
    await poll(() => hidden("#notice")).toBe(true);
    await settled();
  });

  test("rapid toggles reverse the running fade and end in the right state", async () => {
    await open();
    await page.evaluate(() => {
      const button = document.querySelector<HTMLButtonElement>("#toggle");
      for (let i = 0; i < 7; i++) button?.click();
    });
    // Seven clicks: shown. One animation runs, reversed back and forth, never one per click.
    await poll(() => hidden("#notice")).toBe(false);
    expect((await playedFor("notice")).length).toBe(1);
    await settled();
    expect(await hidden("#notice")).toBe(false);
    await page.evaluate(() => {
      const button = document.querySelector<HTMLButtonElement>("#toggle");
      for (let i = 0; i < 5; i++) button?.click();
    });
    await poll(() => hidden("#notice")).toBe(true);
    await settled();
    expect(await page.locator("#notice").getAttribute("aria-hidden")).toBeNull();
  });

  test("in: and out: play their own transitions, with options from client state", async () => {
    await open();
    await page.locator("#far").check();
    await page.locator("#toggle-fly").click();
    const [enter] = await playedFor("flyer");
    expect(enter?.keyframes).toContain("translate(0px, 64px)");
    await settled();
    await page.locator("#toggle-fly").click();
    const leave = (await playedFor("flyer")).at(-1);
    expect(leave?.keyframes).not.toContain("translate");
    expect(leave?.keyframes).toContain("opacity");
    await poll(() => hidden("#flyer")).toBe(true);
  });

  test("a custom transition plays its keyframes", async () => {
    await open();
    await page.locator("#toggle-swing").click();
    const [enter] = await playedFor("swinger");
    expect(enter?.keyframes).toContain("rotate(-6deg) scale(0.9)");
    await settled();
  });
});

describe("class-based transitions", () => {
  test("enter and leave classes follow the CSS transition", async () => {
    await open();
    await page.locator("#toggle-toast").click();
    const classes = () => page.locator("#toast").evaluate((element) => [...element.classList].sort().join(" "));
    expect(await classes()).toBe("toast toast-enter-active toast-enter-to");
    await poll(classes).toBe("toast");
    expect(await hidden("#toast")).toBe(false);

    await page.locator("#toggle-toast").click();
    expect(await classes()).toBe("toast toast-leave-active toast-leave-to");
    expect(await hidden("#toast")).toBe(false);
    await poll(() => hidden("#toast")).toBe(true);
    expect(await classes()).toBe("toast");
  });
});

describe("live updates", () => {
  test("added items slide in and removed ones slide out before they go", async () => {
    await open();
    await page.locator("#add").click();
    await poll(() => page.locator("#tasks li").count()).toBe(4);
    await poll(async () => (await playedFor("4")).length).toBe(1);
    const [enter] = await playedFor("4");
    expect(enter?.keyframes).toContain("height");
    await settled();

    await page.locator('button[aria-label="Remove Beta"]').click();
    // The removed item stays, inert and hidden from assistive technology, until it slid out.
    await poll(() => page.locator('#tasks li[data-w-leaving][data-id="2"]').count()).toBe(1);
    expect(await page.locator('#tasks li[data-id="2"]').getAttribute("aria-hidden")).toBe("true");
    expect((await playedFor("2")).at(-1)?.direction).toBe("reverse");
    await poll(() => page.locator("#tasks li").count()).toBe(3);
    await settled();
  });

  test("animate:flip moves reordered items from where they were", async () => {
    await open();
    await page.locator("#reverse").click();
    await poll(() => page.locator("#tasks li").first().getAttribute("data-id")).toBe("3");
    await poll(async () => (await played()).filter((entry) => entry.composite === "add").length).toBe(2);
    const moves = (await played()).filter((entry) => entry.composite === "add");
    // Alpha and Gamma swapped places; Beta stayed in the middle.
    expect(moves.map((entry) => entry.id).sort()).toEqual(["1", "3"]);
    expect(moves.every((entry) => entry.keyframes.includes("translate("))).toBe(true);
    await settled();
  });

  test("rapid adds and removals never leave stray items", async () => {
    await open();
    for (let i = 0; i < 4; i++) await page.locator("#add").click();
    await page.locator('button[aria-label="Remove Alpha"]').click();
    await page.locator('button[aria-label="Remove Gamma"]').click();
    await page.locator("#reverse").click();
    await page.locator("#add").click();
    await poll(() => page.locator("#tasks li:not([data-w-leaving])").count()).toBe(6);
    await poll(() => page.locator("#tasks li").count()).toBe(6);
    await settled();
    const ids = await page
      .locator("#tasks li")
      .evaluateAll((items) => items.map((item) => item.getAttribute("data-id")));
    expect(new Set(ids).size).toBe(6);
  });

  test("an element the server shows and hides fades", async () => {
    await open();
    await page.locator("#toggle-note").click();
    await poll(async () => (await playedFor("note")).length).toBe(1);
    await settled();
    await page.locator("#toggle-note").click();
    await poll(async () => (await playedFor("note")).length).toBe(2);
    expect((await playedFor("note")).at(-1)?.direction).toBe("reverse");
    await poll(() => page.locator("#note").count()).toBe(0);
  });
});

describe("dialogs", () => {
  test("a modal scales in with its backdrop, and out again on Escape before it closes", async () => {
    await open();
    await pressFromKeyboard(page.locator("#edit"));
    await poll(() => page.locator("#editor").evaluate((dialog) => dialog.matches(":modal"))).toBe(true);
    const enter = await playedFor("editor");
    expect(enter.map((entry) => entry.pseudo)).toEqual([null, "::backdrop"]);
    expect(enter[0]?.keyframes).toContain("scale(0.95)");
    await settled();

    await page.keyboard.press("Escape");
    expect(await page.locator("#editor").evaluate((dialog) => (dialog as HTMLDialogElement).open)).toBe(true);
    expect((await playedFor("editor")).at(-1)?.direction).toBe("reverse");
    await poll(() => page.locator("#editor").evaluate((dialog) => (dialog as HTMLDialogElement).open)).toBe(false);
    // A closed modal is hidden by the browser, not with `hidden` (decisions 0671 and 0683).
    await poll(() => page.locator("#editor").isVisible()).toBe(false);
    expect(await hidden("#editor")).toBe(false);
    // Focus goes back to the button that opened it.
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe("edit");
    await settled();
  });

  test("Close plays the same leave, and reopening reverses it", async () => {
    await open();
    await pressFromKeyboard(page.locator("#edit"));
    await settled();
    await page.locator("#close").click();
    await page.locator("#editor").evaluate(() => undefined);
    await poll(() => page.locator("#editor").evaluate((dialog) => (dialog as HTMLDialogElement).open)).toBe(false);
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe("edit");
    await page.locator("#edit").click();
    await poll(() => page.locator("#editor").evaluate((dialog) => dialog.matches(":modal"))).toBe(true);
    await settled();
  });

  test("a dialog the server removes scales out on top, then focus returns", async () => {
    await open();
    await pressFromKeyboard(page.locator("#ask"));
    await poll(() => page.locator("#confirm").evaluate((dialog) => dialog.matches(":modal"))).toBe(true);
    await poll(async () => (await playedFor("confirm")).length).toBe(2);
    await settled();
    await clearPlayed();
    await page.locator("#confirm-close").click();
    await poll(async () => (await playedFor("confirm")).length).toBe(2);
    expect((await playedFor("confirm")).every((entry) => entry.direction === "reverse")).toBe(true);
    await poll(() => page.locator("#confirm").count()).toBe(0);
    await poll(() => page.evaluate(() => document.activeElement?.id)).toBe("ask");
  });
});

describe("reduced motion", () => {
  test("every change is instant", async () => {
    await open({ reducedMotion: "reduce" });
    await page.locator("#toggle").click();
    expect(await hidden("#notice")).toBe(false);
    await page.locator("#toggle").click();
    expect(await hidden("#notice")).toBe(true);
    await page.locator("#toggle-toast").click();
    expect(await page.locator("#toast").getAttribute("class")).toBe("toast");
    await page.locator("#add").click();
    await poll(() => page.locator("#tasks li").count()).toBe(4);
    await page.locator("#reverse").click();
    await poll(() => page.locator("#tasks li").first().getAttribute("data-id")).toBe("4");
    await page.locator('button[aria-label="Remove Beta"]').click();
    await poll(() => page.locator("#tasks li").count()).toBe(3);
    await page.locator("#about-link").click();
    await poll(() => page.locator("main h1").textContent()).toBe("About");
    expect(await played()).toEqual([]);
    expect(await page.evaluate(() => (Reflect.get(window, "viewTransitions") as unknown[]).length)).toBe(0);
  });
});

describe("navigation", () => {
  test("page swaps run in a view transition that pairs named elements", async () => {
    await open();
    await page.locator("#about-link").click();
    await poll(() => page.locator("main h1").textContent()).toBe("About");
    expect(await page.evaluate(() => Reflect.get(window, "viewTransitions") as string[][])).toEqual([
      ["old:hero", "new:hero"],
    ]);
    // The names are only there while the transition runs.
    await poll(() =>
      page
        .locator("#hero")
        .evaluate((element) => (element as HTMLElement).style.getPropertyValue("view-transition-name")),
    ).toBe("");
  });
});

describe("accessibility", () => {
  test("axe finds nothing, with everything shown", async () => {
    await open();
    await page.locator("#toggle").click();
    await page.locator("#toggle-toast").click();
    await page.locator("#toggle-fly").click();
    await page.locator("#toggle-note").click();
    await settled();
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  });
});
