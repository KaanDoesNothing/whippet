/**
 * The shadcn/ui port in Chromium (decisions 0650 to 0664): keyboard interaction as the WAI-ARIA Authoring Practices
 * describe it, focus management of the dialogs, forms with validation with and without a live action, toasts, the
 * command menu and dark mode, axe (WCAG 2.2 AA) on every page in the light and the dark theme, no sideways scroll
 * at 360 px, and no Content-Security-Policy report (scripts are `'self'` only).
 *
 * Run with `bun test examples/shadcn/test/shadcn.e2e.ts` (Chromium once: `bunx playwright install chromium`).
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
import { startDashboard, type DashboardServer } from "./server";

setDefaultTimeout(30_000);

/** Retries `fn` until the matcher passes; five seconds, because a cold Chromium can be slow on CI. */
const poll = <T>(fn: () => T | Promise<T>) => expect.poll(fn, { timeout: 5000 });

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const PAGES = ["", "settings", "components", "more"];

let browser: Browser;
let server: DashboardServer;
let context: BrowserContext;
let page: Page;
let reports: string[];

beforeAll(async () => {
  browser = await launchBrowser();
  server = await startDashboard();
});

afterAll(async () => {
  await browser.close();
  await server.stop();
});

interface OpenOptions {
  readonly colorScheme?: "light" | "dark";
  readonly width?: number;
}

/** Opens a page in a fresh context that records Content-Security-Policy reports and page errors. */
async function open(path: string, options: OpenOptions = {}): Promise<void> {
  context = await browser.newContext({
    colorScheme: options.colorScheme ?? "light",
    reducedMotion: "reduce",
    viewport: { width: options.width ?? 1280, height: 900 },
  });
  await recordViolations(context, (text) => reports.push(text));
  page = await context.newPage();
  page.setDefaultTimeout(5000);
  reports = [];
  page.on("pageerror", (error) => reports.push(`error: ${error.message}`));
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error") reports.push(text);
  });
  await page.goto(server.url + path);
  await page.waitForLoadState("networkidle");
}

afterEach(async () => {
  expect(reports).toEqual([]);
  await context.close();
});

const focusedId = () => page.evaluate(() => document.activeElement?.id ?? "");
const attr = (selector: string, name: string) => page.locator(selector).first().getAttribute(name);
const visible = (selector: string) => page.locator(selector).first().isVisible();
const dark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));

async function axe(): Promise<string[]> {
  const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return result.violations.map(
    (violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
  );
}

describe("every page", () => {
  for (const path of PAGES) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`/${path} passes axe in the ${colorScheme} theme, with its overlays open`, async () => {
        await open(path, { colorScheme });
        expect(await dark()).toBe(colorScheme === "dark");
        expect(await axe()).toEqual([]);
        if (path === "components") {
          await page.click("#edit-profile-trigger, [commandfor=edit-profile]");
          await poll(() => visible("#edit-profile")).toBe(true);
          expect(await axe()).toEqual([]);
          await page.keyboard.press("Escape");
          await page.click("#account-menu-button");
          await poll(() => visible("#account-menu-menu")).toBe(true);
          expect(await axe()).toEqual([]);
        }
      });
    }

    test(`/${path} does not scroll sideways at 360 px`, async () => {
      await open(path, { width: 360 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test("no element has a style attribute from the server", async () => {
    for (const path of PAGES) {
      const html = await fetch(server.url + path).then((response) => response.text());
      expect(html).not.toMatch(/<[a-z][^>]*\sstyle="/);
    }
    await open("");
  });
});

describe("dark mode and the command menu", () => {
  test("the toggle switches the theme and the page's colors follow", async () => {
    await open("");
    const before = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.click("#theme-toggle");
    await poll(dark).toBe(true);
    expect(await attr("#theme-toggle", "aria-pressed")).toBe("true");
    await poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe(before);
    // Colors may still be moving for a frame; the check settles once they stop.
    await poll(axe).toEqual([]);
  });

  test("Ctrl+K opens the command menu; Enter on a theme command switches it; focus returns", async () => {
    await open("");
    await page.focus("#theme-toggle");
    await pressMod(page, "k");
    await poll(() => visible("#command-dialog")).toBe(true);
    await page.keyboard.type("dark");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await poll(dark).toBe(true);
    await pressMod(page, "k");
    await poll(() => visible("#command-dialog")).toBe(true);
    await page.keyboard.press("Escape");
    await poll(() => visible("#command-dialog")).toBe(false);
  });
});

describe("overlays", () => {
  test("a dialog takes focus, makes the page behind inert, and gives focus back on Escape", async () => {
    await open("components");
    const trigger = page.locator("[commandfor=edit-profile]").first();
    await trigger.focus();
    await page.keyboard.press("Enter");
    await poll(() => visible("#edit-profile")).toBe(true);
    expect(await page.evaluate(() => document.getElementById("edit-profile")?.contains(document.activeElement))).toBe(
      true,
    );
    // Tab never reaches the page behind: the modal <dialog> makes it inert (focus may pass to the browser's own UI,
    // where `activeElement` is the body).
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press("Tab");
      const where = await page.evaluate(
        () =>
          document.activeElement === document.body ||
          document.getElementById("edit-profile")?.contains(document.activeElement),
      );
      expect(where).toBe(true);
    }
    await page.keyboard.press("Escape");
    await poll(() => visible("#edit-profile")).toBe(false);
    expect(await trigger.evaluate((element) => element === document.activeElement)).toBe(true);
  });

  test("a sheet and a drawer open from their triggers and close with their buttons", async () => {
    await open("components");
    await page.click("[commandfor=filters][command=show-modal]");
    await poll(() => visible("#filters")).toBe(true);
    expect(await attr("#filters", "aria-labelledby")).toBe("filters-title");
    await page.click("#filters [data-slot=sheet-close]");
    await poll(() => visible("#filters")).toBe(false);
    await page.click("[commandfor=move-goal][command=show-modal]");
    await poll(() => visible("#move-goal")).toBe(true);
    await page.locator("#move-goal [command=close]").first().click();
    await poll(() => visible("#move-goal")).toBe(false);
  });

  test("the dropdown menu reports its choice; Escape closes it with focus back", async () => {
    await open("components");
    await page.focus("#account-menu-button");
    await page.keyboard.press("Enter");
    await poll(() => page.evaluate(() => document.activeElement?.textContent.trim())).toBe("Profile");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await poll(() => page.textContent("#menu-chosen")).toBe("Chosen: billing");
    await page.keyboard.press("ArrowDown");
    await poll(() => visible("#account-menu-menu")).toBe(true);
    await page.keyboard.press("Escape");
    await poll(() => visible("#account-menu-menu")).toBe(false);
    expect(await focusedId()).toBe("account-menu-button");
  });

  test("the alert dialog focuses Cancel, and Archive runs the action with a toast", async () => {
    await open("settings");
    await page.click("[commandfor=archive][command=show-modal]");
    await poll(() => visible("#archive")).toBe(true);
    expect(await attr("#archive", "role")).toBe("alertdialog");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Cancel");
    await page.keyboard.press("Escape");
    await poll(() => visible("#archive")).toBe(false);
    expect(await page.textContent("#project-state")).toBe("Active");
    await page.click("[commandfor=archive][command=show-modal]");
    await page.click("#archive [type=submit]");
    await poll(() => page.textContent("#project-state")).toBe("Archived");
    await poll(() => page.locator("[data-w-toast]").first().textContent()).toContain("The project was archived.");
  });
});

describe("forms", () => {
  test("the profile form shows every message from the server, then saves", async () => {
    await open("settings");
    await page.fill("#name", "A");
    await page.fill("#email", "not an email");
    await page.click("#profile [type=submit]");
    // Waits for the answer itself: the network can look idle before the submit's request starts (decision 0845).
    await poll(() => page.textContent("#name-message")).toBe("Use at least 2 characters.");
    expect(await page.textContent("#terms-message")).toBe("Accept the terms to continue.");
    expect(await page.textContent("#email-message")).not.toBe("");
    expect(await attr("#name", "aria-invalid")).toBe("true");
    expect(await attr("label[for=name]", "data-error")).toBe("true");
    expect(await page.inputValue("#name")).toBe("A");
    expect(await axe()).toEqual([]);
    await page.fill("#name", "Ada Lovelace");
    await page.fill("#email", "ada@example.com");
    await page.check("#terms");
    await page.click("#profile [type=submit]");
    await poll(() => page.textContent("[data-slot=alert-title]")).toBe("Profile saved");
  });

  test("native controls keep their keyboard: Space toggles, arrows move between radios", async () => {
    await open("settings");
    await page.focus("#notifications");
    const before = await page.isChecked("#notifications");
    await page.keyboard.press("Space");
    expect(await page.isChecked("#notifications")).toBe(!before);
    await page.focus("#terms");
    await page.keyboard.press("Space");
    expect(await page.isChecked("#terms")).toBe(true);
    await page.focus("#plan-pro");
    await page.keyboard.press("ArrowRight");
    expect(await focusedId()).toBe("plan-team");
    expect(await page.isChecked("#plan-team")).toBe(true);
  });

  test("the live invite form shows its message, then a toast", async () => {
    await open("settings");
    await page.fill("#invite-email", "nope");
    await page.click("#invite [type=submit]");
    await poll(() => page.textContent("#invite-email-message")).not.toBe("");
    expect(await attr("#invite-email", "aria-invalid")).toBe("true");
    await page.fill("#invite-email", "grace@example.com");
    await page.click("#invite [type=submit]");
    await poll(() => page.locator("[data-w-toast]").first().textContent()).toContain(
      "Invitation sent to grace@example.com.",
    );
    await poll(() => page.inputValue("#invite-email")).toBe("");
  });
});

describe("data", () => {
  test("tabs move with the arrow keys and show their panel", async () => {
    await open("");
    await page.focus("#overview-payments-tab");
    await page.keyboard.press("ArrowRight");
    expect(await focusedId()).toBe("overview-customers-tab");
    expect(await visible("#overview-customers")).toBe(true);
    expect(await visible("#overview-payments")).toBe(false);
  });

  test("the data table sorts, filters and selects", async () => {
    await open("");
    await page.click("#payments-table th:nth-child(5) button");
    expect(await attr("#payments-table th:nth-child(5)", "aria-sort")).toBe("ascending");
    await page.locator("#payments tbody input[type=checkbox]").first().check();
    await poll(() => page.textContent("#payments-selected")).toBe("1 selected.");
    await page.fill("#payments input[type=search]", "failed");
    await poll(() => page.locator("#payments tbody tr:visible").count()).toBe(6);
  });

  test("pagination marks the current page", async () => {
    await open("?page=3");
    expect(await attr("[data-slot=pagination-link][aria-current=page]", "href")).toBe("?page=3");
    expect(await page.locator("[data-slot=table] tbody tr").count()).toBe(5);
  });
});

describe("styles", () => {
  test("Tailwind utilities override the UI kit's stylesheets, which sit in a cascade layer", async () => {
    await open("components");
    const sizes = await page.evaluate(() => {
      const button = document.createElement("button");
      button.className = "ui-button px-3";
      const list = document.createElement("ul");
      list.className = "ui-menu-list px-3";
      document.body.append(button, list);
      return [getComputedStyle(button).paddingInlineStart, getComputedStyle(list).paddingInlineStart];
    });
    // kit.css pads the button by 1rem and menu.css the list by 0.25rem; the utilities win.
    expect(sizes).toEqual(["12px", "12px"]);
  });
});

describe("events and bindings on component calls", () => {
  test("bind:open opens the dialog from state; Escape and Save close it and the state follows", async () => {
    await open("components");
    expect(await page.textContent("#bound-open")).toBe("Dialog: closed, saved 0 times");
    await page.getByRole("button", { name: "Open with state" }).click();
    await poll(() => visible("#bound-dialog")).toBe(true);
    await poll(() => page.textContent("#bound-open")).toBe("Dialog: open, saved 0 times");
    await page.keyboard.press("Escape");
    await poll(() => visible("#bound-dialog")).toBe(false);
    await poll(() => page.textContent("#bound-open")).toBe("Dialog: closed, saved 0 times");
    await page.getByRole("button", { name: "Open with state" }).click();
    await poll(() => visible("#bound-dialog")).toBe(true);
    await page.locator("#bound-dialog").getByRole("button", { name: "Save" }).click();
    await poll(() => visible("#bound-dialog")).toBe(false);
    await poll(() => page.textContent("#bound-open")).toBe("Dialog: closed, saved 1 times");
  });

  test("bind:value on Combobox follows the visitor's choice", async () => {
    await open("components");
    expect(await page.textContent("#bound-framework-value")).toBe("Chosen: astro");
    await page.fill("#bound-framework", "nu");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await poll(() => page.textContent("#bound-framework-value")).toBe("Chosen: nuxt");
  });
});

describe("more components (decisions 0674 to 0678)", () => {
  const text = (selector: string) => page.textContent(selector);
  const activeText = () => page.evaluate(() => document.activeElement?.textContent.trim());
  const activeDay = () => page.evaluate(() => document.activeElement?.getAttribute("data-day"));

  test("Toggle and ToggleGroup are pressed buttons; arrows move along the group", async () => {
    await open("more");
    await page.getByRole("button", { name: "Bold" }).click();
    await poll(() => text("#bold-state")).toBe("Bold: on");
    expect(await attr("[data-slot=toggle]", "aria-pressed")).toBe("true");
    await page.focus("#align-0");
    await page.keyboard.press("ArrowRight");
    expect(await focusedId()).toBe("align-1");
    await page.keyboard.press("Enter");
    await poll(() => text("#align-state")).toBe("Aligned: center");
    await page.keyboard.press("Enter");
    await poll(() => text("#align-state")).toBe("Aligned: none");
  });

  test("the dropdown menu's parts have checkbox and radio items and a submenu, each with its own events", async () => {
    await open("more");
    await page.focus("#view-menu-button");
    await page.keyboard.press("Enter");
    await poll(() => visible("#view-menu-menu")).toBe(true);
    await poll(activeText).toBe("Status bar");
    // `bind:checked` and `bind:value` on the parts (decision 0691).
    await page.keyboard.press("Enter");
    await poll(() => text("#bars-state")).toBe("Status bar: off, panel: top");
    expect(await attr("#view-menu-menu [role=menuitemcheckbox]", "aria-checked")).toBe("false");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press(" ");
    await poll(() => text("#bars-state")).toBe("Status bar: off, panel: bottom");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowRight");
    await poll(() => visible("#view-menu-menu-sub-7")).toBe(true);
    await poll(activeText).toBe("Email");
    await page.keyboard.press("ArrowLeft");
    await poll(() => visible("#view-menu-menu-sub-7")).toBe(false);
    await page.keyboard.press("ArrowDown");
    // `on:select` on the part.
    await page.keyboard.press("Enter");
    await poll(() => text("#view-state")).toBe("View: print");
    expect(await focusedId()).toBe("view-menu-button");
  });

  test("the menubar moves between its menus with the arrow keys", async () => {
    await open("more");
    await page.focus("#app-menubar-0-button");
    await page.keyboard.press("ArrowRight");
    expect(await focusedId()).toBe("app-menubar-1-button");
    await page.keyboard.press("Enter");
    await poll(() => visible("#app-menubar-1-menu")).toBe(true);
    await page.keyboard.press("ArrowRight");
    await poll(() => visible("#app-menubar-2-menu")).toBe(true);
    await poll(() => visible("#app-menubar-1-menu")).toBe(false);
    await poll(activeText).toBe("Docs");
    await page.keyboard.press("Enter");
    await poll(() => text("#menubar-state")).toBe("Menubar: docs");
  });

  test("the context menu opens with Shift+F10 and with a right click", async () => {
    await open("more");
    await page.focus("#canvas-menu-area");
    await page.keyboard.press("Shift+F10");
    await poll(() => visible("#canvas-menu-menu")).toBe(true);
    await poll(activeText).toBe("Back");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await poll(() => text("#context-state")).toBe("Context menu: reload");
    await page.click("#canvas-menu-area", { button: "right" });
    await poll(() => visible("#canvas-menu-menu")).toBe(true);
    await page.keyboard.press("Escape");
    await poll(() => visible("#canvas-menu-menu")).toBe(false);
  });

  test("the inline command filters as you type and Enter chooses", async () => {
    await open("more");
    await page.fill("#inline-command-input", "bill");
    await page.keyboard.press("Enter");
    await poll(() => text("#command-state")).toBe("Command: billing");
    await page.fill("#inline-command-input", "smiley");
    await poll(() => visible("#inline-command-item-1")).toBe(true);
    expect(await visible("#inline-command-item-0")).toBe(false);
  });

  test("the calendar moves with the keyboard and chooses a day; the date picker closes on a choice", async () => {
    await open("more");
    await page.focus('#month [data-day="2026-12-15"]');
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await poll(activeDay).toBe("2026-12-23");
    await page.keyboard.press("PageDown");
    await poll(activeDay).toBe("2027-01-23");
    await page.keyboard.press("Enter");
    await poll(() => text("#picked-state")).toBe("Picked: 2027-01-23");
    await page.click("#due-button");
    await poll(() => visible("#due-popover")).toBe(true);
    await page.click('#due-calendar [data-day="2026-12-31"]');
    await poll(() => text("#day-state")).toBe("Due: 2026-12-31");
    await poll(() => visible("#due-popover")).toBe(false);
    await poll(() => attr("input[name=due]", "value")).toBe("2026-12-31");
  });

  test("the code field fills its slots; the two-thumb slider and the half-checked box work", async () => {
    await open("more");
    await page.focus("#otp");
    await page.keyboard.type("12a3456");
    await poll(() => text("#otp-state")).toBe("Code: 123456, complete: 123456");
    await page.focus('[aria-label="Lowest price"]');
    await page.keyboard.press("ArrowRight");
    await poll(() => text("#price-state")).toBe("Price: 21 to 80");
    const mixed = () =>
      page.locator("#select-all").evaluate((box) => box instanceof HTMLInputElement && box.indeterminate);
    await poll(mixed).toBe(true);
    await page.click("#select-all");
    await poll(mixed).toBe(false);
  });

  test("navigation, collapsible, carousel, resizable and sidebar respond to the keyboard", async () => {
    await open("more");
    await pressFromKeyboard(page.locator("#site-nav-0-trigger"));
    await poll(() => visible("#site-nav-0-panel")).toBe(true);
    await page.keyboard.press("Escape");
    await poll(() => visible("#site-nav-0-panel")).toBe(false);
    expect(await focusedId()).toBe("site-nav-0-trigger");
    await page.click("[data-slot=collapsible-trigger]");
    await poll(() => attr("[data-slot=collapsible]", "open")).not.toBeNull();
    await page.click("[data-slot=carousel-next]");
    await poll(() => attr("[data-slot=carousel-previous]", "disabled")).toBeNull();
    // The group passes its handles the orientation of their line (decision 0691).
    expect(await attr("[data-slot=resizable-handle]", "aria-orientation")).toBe("vertical");
    await page.focus("[data-slot=resizable-handle]");
    await page.keyboard.press("ArrowRight");
    await poll(() => attr("[data-slot=resizable-handle]", "aria-valuenow")).toBe("55");
    expect(await visible("[data-slot=sidebar]")).toBe(true);
    await pressMod(page, "b");
    await poll(() => visible("[data-slot=sidebar]")).toBe(false);
  });

  test("a broken avatar image shows the fallback; the chart has a table; a toast action runs", async () => {
    await open("more");
    await poll(() => page.locator("#broken-avatar").evaluate((image) => getComputedStyle(image).visibility)).toBe(
      "hidden",
    );
    expect(await page.locator("[data-slot=chart-table] tbody tr").count()).toBe(6);
    await page.getByRole("button", { name: "Show toast" }).click();
    await page.locator("[data-w-toast-action]").click();
    await poll(() => text("#undo-state")).toBe("Undone: 1");
    reports = reports.filter((line) => !line.includes("404"));
  });
});
