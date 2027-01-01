/**
 * `whippet-lang/ui` in Chromium (decisions 0520 to 0529): every widget's keyboard interaction as the WAI-ARIA
 * Authoring Practices describe it, focus management, axe in the light and the dark theme, no horizontal overflow at
 * 360 px, reduced motion, and no Content-Security-Policy report (scripts are `'self'` only).
 *
 * Run with `bun test examples/ui/test/ui.e2e.ts` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import AxeBuilder from "@axe-core/playwright";
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import {
  launchBrowser,
  pressFromKeyboard,
  pressMod,
  recordViolations,
} from "../../../packages/whippet/test/e2e-browser.ts";
import { startGallery, type GalleryServer } from "./server";

setDefaultTimeout(30_000);

/** Retries `fn` until the matcher passes; five seconds, because a cold Chromium can be slow on CI. */
const poll = <T>(fn: () => T | Promise<T>) => expect.poll(fn, { timeout: 5000 });

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const PAGES = ["", "tabs", "accordion", "menu", "combobox", "tooltip", "dialog", "table", "palette", "skeleton"];

let browser: Browser;
let server: GalleryServer;
let context: BrowserContext;
let page: Page;
let reports: string[];

beforeAll(async () => {
  browser = await launchBrowser();
  server = await startGallery();
});

afterAll(async () => {
  await browser.close();
  await server.stop();
});

interface OpenOptions {
  readonly colorScheme?: "light" | "dark";
  readonly width?: number;
  readonly reducedMotion?: "reduce" | "no-preference";
}

/** Opens a gallery page in a fresh context that records Content-Security-Policy reports and page errors. */
async function open(path: string, options: OpenOptions = {}): Promise<void> {
  context = await browser.newContext({
    colorScheme: options.colorScheme ?? "light",
    reducedMotion: options.reducedMotion ?? "reduce",
    viewport: { width: options.width ?? 1024, height: 768 },
  });
  await recordViolations(context, (text) => reports.push(text));
  page = await context.newPage();
  // A step that cannot happen fails in five seconds, before the test's own timeout closes the browser.
  page.setDefaultTimeout(5000);
  reports = [];
  page.on("pageerror", (error) => reports.push(`error: ${error.message}`));
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error") reports.push(text);
  });
  await page.goto(server.url + path);
  // The client bundle is a module script: wait until it connected the roots.
  await page.waitForLoadState("networkidle");
}

afterEach(async () => {
  expect(reports).toEqual([]);
  await context.close();
});

const focusedId = () => page.evaluate(() => document.activeElement?.id ?? "");
const attr = (selector: string, name: string) => page.locator(selector).first().getAttribute(name);
const visible = (selector: string) => page.locator(selector).first().isVisible();

describe("Tabs", () => {
  test("arrow keys, Home and End move focus and select (automatic activation)", async () => {
    await open("tabs");
    expect(await visible("#settings-general")).toBe(true);
    expect(await visible("#settings-billing")).toBe(false);
    await page.focus("#settings-general-tab");
    await page.keyboard.press("ArrowRight");
    expect(await focusedId()).toBe("settings-billing-tab");
    expect(await attr("#settings-billing-tab", "aria-selected")).toBe("true");
    expect(await attr("#settings-general-tab", "tabindex")).toBe("-1");
    expect(await visible("#settings-billing")).toBe(true);
    expect(await visible("#settings-general")).toBe(false);
    await page.keyboard.press("End");
    expect(await focusedId()).toBe("settings-team-tab");
    await page.keyboard.press("ArrowRight");
    expect(await focusedId()).toBe("settings-general-tab");
    await page.keyboard.press("ArrowLeft");
    expect(await focusedId()).toBe("settings-team-tab");
    await page.keyboard.press("Home");
    expect(await focusedId()).toBe("settings-general-tab");
    // Tab leaves the tab list for the panel.
    await page.keyboard.press("Tab");
    expect(await focusedId()).toBe("settings-general");
  });

  test("right to left reverses the arrows; vertical tabs use up and down", async () => {
    await open("tabs");
    await page.focus("#rtl-one-tab");
    await page.keyboard.press("ArrowLeft");
    expect(await focusedId()).toBe("rtl-two-tab");
    expect(await visible("#rtl-two")).toBe(true);
    expect(await visible("#side-team")).toBe(true);
    await page.focus("#side-team-tab");
    await page.keyboard.press("ArrowDown");
    expect(await focusedId()).toBe("side-general-tab");
    await page.keyboard.press("ArrowUp");
    expect(await focusedId()).toBe("side-team-tab");
  });
});

describe("Accordion", () => {
  test("buttons toggle their regions and arrow keys move between headers", async () => {
    await open("accordion");
    expect(await attr("#shipping-trigger", "aria-expanded")).toBe("true");
    expect(await visible("#shipping-panel")).toBe(true);
    expect(await visible("#returns-panel")).toBe(false);
    await page.focus("#returns-trigger");
    await page.keyboard.press("Enter");
    expect(await attr("#returns-trigger", "aria-expanded")).toBe("true");
    await poll(() => visible("#returns-panel")).toBe(true);
    await page.keyboard.press("ArrowDown");
    expect(await focusedId()).toBe("support-trigger");
    await page.keyboard.press("Home");
    expect(await focusedId()).toBe("shipping-trigger");
    await page.keyboard.press("End");
    expect(await focusedId()).toBe("support-trigger");
    await page.keyboard.press("Space");
    expect(await attr("#support-trigger", "aria-expanded")).toBe("true");
  });

  test("a single accordion keeps one section open", async () => {
    await open("accordion");
    await page.click("#first-trigger");
    expect(await attr("#first-trigger", "aria-expanded")).toBe("true");
    await page.click("#second-trigger");
    expect(await attr("#second-trigger", "aria-expanded")).toBe("true");
    await poll(() => attr("#first-trigger", "aria-expanded")).toBe("false");
    // The other accordion is not affected.
    expect(await attr("#shipping-trigger", "aria-expanded")).toBe("true");
  });
});

describe("DropdownMenu", () => {
  test("Enter opens on the first item; arrows, Home, End and letters move; Enter chooses", async () => {
    await open("menu");
    await page.focus("#actions-button");
    await page.keyboard.press("Enter");
    expect(await attr("#actions-button", "aria-expanded")).toBe("true");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Edit");
    await page.keyboard.press("ArrowDown");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Duplicate");
    await page.keyboard.press("End");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Help");
    await page.keyboard.press("ArrowDown");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Edit");
    await page.keyboard.press("ArrowUp");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Help");
    await page.keyboard.press("Home");
    await page.keyboard.press("d");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Duplicate");
    await page.keyboard.press("d");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Delete");
    await page.keyboard.press("Enter");
    await poll(() => page.textContent("#chosen")).toBe("Chosen: delete");
    expect(await visible("#actions-menu")).toBe(false);
    expect(await focusedId()).toBe("actions-button");
  });

  test("ArrowUp opens on the last item, Escape closes with focus back, disabled items do nothing", async () => {
    await open("menu");
    await page.focus("#actions-button");
    await page.keyboard.press("ArrowUp");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Help");
    await page.keyboard.press("Escape");
    expect(await visible("#actions-menu")).toBe(false);
    expect(await focusedId()).toBe("actions-button");
    await page.click("#actions-button");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Archive");
    await page.keyboard.press("Enter");
    expect(await page.textContent("#chosen")).toBe("Chosen: nothing yet");
    expect(await visible("#actions-menu")).toBe(true);
    // A click outside closes it.
    await page.click("h1");
    await poll(() => visible("#actions-menu")).toBe(false);
  });
});

describe("Combobox", () => {
  test("typing filters, arrows set the active option, Enter chooses it", async () => {
    await open("combobox");
    await page.focus("#country");
    await page.keyboard.type("sw");
    await poll(() => visible("#country-listbox")).toBe(true);
    expect(await page.locator("#country-listbox [role=option]:visible").allTextContents()).toEqual([
      "Sweden",
      "Switzerland",
    ]);
    await page.keyboard.press("ArrowDown");
    expect(await attr("#country", "aria-activedescendant")).toBe("country-option-0");
    await page.keyboard.press("ArrowDown");
    expect(await attr("#country", "aria-activedescendant")).toBe("country-option-1");
    await page.keyboard.press("ArrowDown");
    expect(await attr("#country", "aria-activedescendant")).toBe("country-option-0");
    await page.keyboard.press("Enter");
    expect(await page.inputValue("#country")).toBe("Sweden");
    await poll(() => page.textContent("#picked")).toBe("Picked: sweden");
    expect(await page.inputValue("input[name=country]")).toBe("sweden");
    expect(await attr("#country", "aria-expanded")).toBe("false");
    expect(await focusedId()).toBe("country");
  });

  test("Escape closes the list, then clears the field; the async list fetches", async () => {
    await open("combobox");
    await page.focus("#country");
    await page.keyboard.type("fr");
    await poll(() => visible("#country-listbox")).toBe(true);
    await page.keyboard.press("Escape");
    expect(await attr("#country", "aria-expanded")).toBe("false");
    await page.keyboard.press("Escape");
    expect(await page.inputValue("#country")).toBe("");
    await page.focus("#remote");
    await page.keyboard.type("No");
    await poll(() => page.locator("#remote-listbox [role=option]:visible").allTextContents()).toEqual(["Norway"]);
    await page.click("#remote-option-0");
    expect(await page.inputValue("#remote")).toBe("Norway");
  });
});

describe("Tooltip and Popover", () => {
  test("the tooltip shows on focus, describes its button and hides with Escape", async () => {
    await open("tooltip");
    expect(await attr(".ui-tooltip-trigger", "aria-describedby")).toBe("save-tip");
    await page.focus(".ui-tooltip-trigger");
    await poll(() => visible("#save-tip")).toBe(true);
    await page.keyboard.press("Escape");
    await poll(() => visible("#save-tip")).toBe(false);
    await page.hover("h1");
    await page.hover(".ui-tooltip-trigger");
    await poll(() => visible("#save-tip")).toBe(true);
  });

  test("the popover opens from its button and Escape returns focus", async () => {
    await open("tooltip");
    await pressFromKeyboard(page.locator("#filters-button"));
    await poll(() => visible("#filters")).toBe(true);
    await page.keyboard.press("Tab");
    expect(await focusedId()).toBe("only-open");
    await page.keyboard.press("Escape");
    await poll(() => visible("#filters")).toBe(false);
    expect(await focusedId()).toBe("filters-button");
  });
});

describe("Dialog and Drawer", () => {
  test("the dialog is modal, closes with Escape and its button, and focus returns", async () => {
    await open("dialog");
    await pressFromKeyboard(page.locator("text=Rename").first());
    await poll(() => page.evaluate(() => document.querySelector<HTMLDialogElement>("#rename")?.open)).toBe(true);
    expect(await page.evaluate(() => document.querySelector("#rename:modal") !== null)).toBe(true);
    expect(await page.evaluate(() => document.querySelector("#rename")?.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await poll(() => visible("#rename")).toBe(false);
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Rename");
    await pressFromKeyboard(page.locator("#open-from-elsewhere"));
    await poll(() => visible("#rename")).toBe(true);
    await page.click("#rename [aria-label=Close]");
    await poll(() => visible("#rename")).toBe(false);
    expect(await focusedId()).toBe("open-from-elsewhere");
  });

  test("the drawer opens at the end edge", async () => {
    await open("dialog");
    await page.click("text=Open cart");
    await poll(() => visible("#cart")).toBe(true);
    const box = await page.locator("#cart").boundingBox();
    expect(Math.round((box?.x ?? 0) + (box?.width ?? 0))).toBe(1024);
    await page.keyboard.press("Escape");
    await poll(() => visible("#cart")).toBe(false);
  });
});

describe("DataTable", () => {
  const firstCells = (table: string, column: number) =>
    page.locator(`#${table} tbody tr:visible td:nth-child(${String(column)})`).allTextContents();

  test("sorts, filters, pages and selects in the browser", async () => {
    await open("table");
    expect(await page.locator("#people tbody tr:visible").count()).toBe(10);
    await page.click("#people th:nth-child(4) button");
    expect(await attr("#people th:nth-child(4)", "aria-sort")).toBe("ascending");
    const ages = (await firstCells("people", 4)).map(Number);
    expect(ages).toEqual([...ages].sort((a, b) => a - b));
    await page.click("#people th:nth-child(4) button");
    expect(await attr("#people th:nth-child(4)", "aria-sort")).toBe("descending");
    await page.click("text=Next >> nth=0");
    await poll(() => page.textContent(".ui-table-status >> nth=0")).toBe("Page 2 of 3, 24 rows");
    await page.fill(".ui-table-filter input >> nth=0", "ada");
    await poll(() => page.textContent(".ui-table-status >> nth=0")).toBe("Page 1 of 1, 2 rows");
    await page.check("#people tbody tr:visible input >> nth=0");
    await poll(() => page.textContent("#picked")).toMatch(/^Selected: \d+$/);
  });

  test("with server, each change is an action of the live component around it", async () => {
    await open("table");
    expect(await page.locator("#people-server tbody tr").count()).toBe(5);
    expect(await page.textContent(".ui-table-status >> nth=1")).toBe("Page 1 of 5, 24 rows");
    await page.click("#server-table >> text=Next");
    await poll(() => page.textContent(".ui-table-status >> nth=1")).toBe("Page 2 of 5, 24 rows");
    await poll(() => firstCells("people-server", 2)).toContain("Barbara 6");
    await page.click("#people-server th:nth-child(4) button");
    // Sorting goes back to the first page.
    await poll(() => page.textContent(".ui-table-status >> nth=1")).toBe("Page 1 of 5, 24 rows");
    await poll(async () => (await firstCells("people-server", 4))[0]).toBe("22");
    const ages = (await firstCells("people-server", 4)).map(Number);
    expect(ages).toEqual([...ages].sort((a, b) => a - b));
    expect(await attr("#people-server th:nth-child(4)", "aria-sort")).toBe("ascending");
  });
});

describe("CommandPalette", () => {
  test("Ctrl+K opens it, typing filters, arrows move, Enter runs, focus returns", async () => {
    await open("palette");
    await page.focus("h1");
    await pressMod(page, "k");
    await poll(() => visible(".ui-palette-dialog")).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("combobox");
    await page.keyboard.type("new");
    expect(await page.locator("#commands-list [role=option]:visible").allTextContents()).toEqual(["New file Actions"]);
    await page.keyboard.press("ArrowDown");
    expect(await attr(".ui-palette-dialog input", "aria-activedescendant")).toBe("commands-2");
    await page.keyboard.press("Enter");
    await poll(() => page.textContent("#ran")).toBe("Ran: new");
    await poll(() => visible(".ui-palette-dialog")).toBe(false);
  });

  test("Escape closes it and a page item navigates", async () => {
    await open("palette");
    await pressFromKeyboard(page.locator(".ui-palette-button"));
    await poll(() => visible(".ui-palette-dialog")).toBe(true);
    await page.keyboard.press("Escape");
    await poll(() => visible(".ui-palette-dialog")).toBe(false);
    // The close event set the state back, so the button says the dialog is closed.
    await poll(() => attr(".ui-palette-button", "aria-expanded")).toBe("false");
    expect(await page.evaluate(() => document.activeElement?.className)).toContain("ui-palette-button");
    await pressMod(page, "k");
    await poll(() => page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("combobox");
    await page.keyboard.type("tabs");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/tabs$/);
  });

  test("opened again before the browser fires its close event, it stays open", async () => {
    await open("palette");
    await pressMod(page, "k");
    await poll(() => visible(".ui-palette-dialog")).toBe(true);
    // The browser fires `close` in a task of its own: reopening in the same task makes that event arrive while the
    // dialog is open again, as a fast Ctrl+K right after choosing a command can. It must not close the dialog.
    const stillOpen = await page.evaluate(async () => {
      const dialog = document.querySelector(".ui-palette-dialog");
      if (!(dialog instanceof HTMLDialogElement)) return null;
      const fired = new Promise((resolve) => {
        dialog.addEventListener("close", () => setTimeout(resolve), { once: true });
      });
      dialog.close();
      // `mod` is Cmd where the browser says it runs on an Apple platform, as Playwright's WebKit does.
      const apple = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
      const init = { key: "k", ctrlKey: !apple, metaKey: apple, bubbles: true, cancelable: true };
      window.dispatchEvent(new KeyboardEvent("keydown", init));
      await fired;
      return dialog.open;
    });
    expect(stillOpen).toBe(true);
    expect(await attr(".ui-palette-button", "aria-expanded")).toBe("true");
    expect(await page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("combobox");
  });
});

describe("Skeleton", () => {
  test("shapes are hidden from assistive technology behind one status", async () => {
    await open("skeleton");
    expect(await page.locator("#placeholder [role=status]").first().textContent()).toBe("Loading the article");
    expect(await page.locator("#placeholder .ui-skeleton:not([aria-hidden=true])").count()).toBe(0);
    await page.click("#toggle");
    expect(await visible("#placeholder")).toBe(false);
    expect(await visible("#content")).toBe(true);
    // A tag chosen by client state, in a block the browser renders (decision 0683).
    expect(await page.locator("#loaded").evaluate((element) => element.localName)).toBe("aside");
  });
});

describe("every page", () => {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`is axe clean in the ${colorScheme} theme, with menus and dialogs open`, async () => {
      for (const path of PAGES) {
        await open(path, { colorScheme });
        if (path === "menu") await page.click("#actions-button");
        if (path === "combobox") await page.click("#country");
        if (path === "palette") await page.click(".ui-palette-button");
        const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
        expect({ path, violations: results.violations.map((violation) => violation.id) }).toEqual({
          path,
          violations: [],
        });
        expect(reports).toEqual([]);
        await context.close();
      }
      // afterEach closes the last context again.
      await open("");
    });
  }

  test("fits 360 px without horizontal scrolling and writes no style attribute", async () => {
    for (const path of PAGES) {
      await open(path, { width: 360 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect({ path, overflow }).toEqual({ path, overflow: 0 });
      expect(await page.locator("body [style]").count()).toBe(0);
      await context.close();
    }
    await open("");
  });

  test("reduced motion turns the kit's transitions off", async () => {
    await open("accordion", { reducedMotion: "reduce" });
    expect(
      await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ui-duration")),
    ).toBe("0ms");
    await context.close();
    await open("accordion", { reducedMotion: "no-preference" });
    expect(
      await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ui-duration")),
    ).toBe("160ms");
  });
});
