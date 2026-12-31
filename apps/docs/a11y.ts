/**
 * Browser checks for the built docs site, as the brief's quality bar asks: axe (WCAG 2.2 AA) in light and
 * dark mode, no horizontal scroll at 360 px, and a keyboard pass over every page. It is a script rather than
 * a `bun test` file because it needs Chromium and a fresh build; `bun run check` runs it after `docs:build`.
 *
 * Run with `bun run docs:a11y` from the repository root after `bun run docs:build`.
 * Install the browser once with `bunx playwright install chromium`.
 */
import AxeBuilder from "@axe-core/playwright";
import { join } from "node:path";
import { chromium, type Page } from "playwright";
import { loadCollection } from "whippet-lang/content";
import { serveStatic } from "./lib/serve";
import { sitePages } from "./lib/site";

const dist = join(import.meta.dir, "dist/public");
const pages = await sitePages(() => loadCollection(join(import.meta.dir, "app/content"), "docs"));
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const WIDTHS = [360, 1280] as const;
const THEMES = ["light", "dark"] as const;
/** Tab stops allowed beyond the page's focusable elements before focus counts as trapped or cycling. */
const EXTRA_TAB_STOPS = 20;

/** Runs in the page: how many elements could take focus. Long reference pages have hundreds of links. */
function countFocusable(): number {
  return document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')
    .length;
}

/** What the keyboard pass learns about the element that has focus. */
interface FocusStop {
  readonly label: string;
  readonly kind: "skip" | "menu" | "nav" | "search" | "theme" | "copy" | "other";
  readonly visibleFocus: boolean;
  readonly onScreen: boolean;
}

const failures: string[] = [];
const fail = (where: string, message: string) => failures.push(`${where}: ${message}`);

/** Runs in the page: describes the focused element, or returns null when focus is back on the body. */
function describeFocus(): FocusStop | null {
  const element = document.activeElement;
  if (!(element instanceof HTMLElement) || element === document.body) return null;
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  // Defined here, not at module level: Playwright sends this function to the page as source text.
  const kinds: [FocusStop["kind"], string][] = [
    ["skip", 'a[href="#content"]'],
    ["menu", ".nav-menu > summary"],
    // The sidebar (links and its group toggles) and the header's section links.
    ["nav", 'nav[aria-label="Documentation"] *, nav[aria-label="Sections"] *'],
    ["search", "#search-input"],
    ["theme", "#theme-toggle"],
    ["copy", ".code .copy"],
  ];
  const kind = kinds.find(([, selector]) => element.matches(selector))?.[0] ?? "other";
  const outline = style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2;
  const text = (element.getAttribute("aria-label") ?? element.textContent).trim().slice(0, 40);
  return {
    label: `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""} "${text}"`,
    kind,
    visibleFocus: outline || style.boxShadow !== "none",
    onScreen: rect.width > 1 && rect.height > 1 && rect.bottom > 0 && rect.top < innerHeight,
  };
}

/** Tabs through the whole page from the top and checks every stop. */
async function checkKeyboard(page: Page, where: string): Promise<void> {
  const stops: FocusStop[] = [];
  const limit = (await page.evaluate(countFocusable)) + EXTRA_TAB_STOPS;
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(describeFocus);
    if (!stop) break;
    stops.push(stop);
  }
  if (stops.length >= limit) fail(where, `focus never left the page after ${limit} tabs`);
  if (stops[0]?.kind !== "skip") fail(where, `first tab stop is ${stops[0]?.label ?? "nothing"}, not the skip link`);
  for (const stop of stops) {
    if (!stop.visibleFocus) fail(where, `no visible focus indicator on ${stop.label}`);
    if (!stop.onScreen) fail(where, `focused element is not on screen: ${stop.label}`);
  }
  const count = (kind: FocusStop["kind"]) => stops.filter((stop) => stop.kind === kind).length;
  // On small screens the pages list starts closed behind its "Menu" toggle; checkMenu opens it. Sidebar groups
  // are disclosures, so their toggles are tab stops too.
  const navLinks = await page
    .locator(
      'nav[aria-label="Documentation"] :is(a, .nav-group > summary, .nav-sub > summary):visible, nav[aria-label="Sections"] a:visible',
    )
    .count();
  if (count("nav") !== navLinks) fail(where, `reached ${count("nav")} of ${navLinks} navigation links`);
  const menus = await page.locator(".nav-menu > summary:visible").count();
  if (count("menu") !== menus) fail(where, 'the "Menu" toggle is not reachable by keyboard');
  if (menus === 0 && navLinks === 0) fail(where, "no navigation is visible");
  if (count("search") !== 1) fail(where, "search box not reachable by keyboard");
  if (count("theme") !== 1) fail(where, "theme toggle not reachable by keyboard");
  const copyButtons = await page.locator(".code .copy").count();
  if (count("copy") !== copyButtons) fail(where, `reached ${count("copy")} of ${copyButtons} copy buttons`);
}

async function checkAxe(page: Page, where: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  for (const violation of results.violations) {
    const targets = violation.nodes.map((node) => node.target.join(" ")).slice(0, 3);
    fail(where, `axe ${violation.id} (${violation.impact ?? "?"}): ${violation.help} at ${targets.join(", ")}`);
  }
}

/**
 * Wider glyphs than this machine's fonts: other systems (Linux CI) substitute fonts with other metrics, and a block
 * that fits by a few pixels here can push the page sideways there. Letter spacing stands in for those fonts.
 */
const WIDE_GLYPHS = "*, *::before, *::after { letter-spacing: 0.12em !important; word-spacing: 0.2em !important; }";

/** Runs in the page: the page's overflow, naming the outermost elements that stick out of no scroll container. */
function measureOverflow(): string | null {
  const root = document.documentElement;
  if (root.scrollWidth <= root.clientWidth) return null;
  const scrolls = (element: Element) =>
    ["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(element).overflowX);
  const wide = [...document.querySelectorAll<HTMLElement>("body *")].filter((element) => {
    if (element.getBoundingClientRect().right <= root.clientWidth + 1) return false;
    // Content scrolled inside a code block or table region is fine; what sticks out of the page is not.
    for (let up = element.parentElement; up !== null && up !== document.body; up = up.parentElement) {
      if (scrolls(up)) return false;
    }
    return true;
  });
  const names = wide
    .filter((element) => element.parentElement === null || !wide.includes(element.parentElement))
    .slice(0, 3)
    .map((element) => `${element.tagName.toLowerCase()}.${[...element.classList].slice(0, 2).join(".")}`);
  return `${String(root.scrollWidth)}px wide (${names.join(", ") || "no single element"})`;
}

/** No horizontal scroll at 360 px, with this machine's fonts and with wider ones. */
async function checkOverflow(page: Page, where: string): Promise<void> {
  const overflow = await page.evaluate(measureOverflow);
  if (overflow) fail(where, `horizontal scroll at 360px: ${overflow}`);
  await page.evaluate((css) => {
    const style = document.createElement("style");
    style.id = "a11y-wide-glyphs";
    style.textContent = css;
    document.head.append(style);
  }, WIDE_GLYPHS);
  const wide = await page.evaluate(measureOverflow);
  if (wide && !overflow) fail(where, `horizontal scroll at 360px with wider fonts: ${wide}`);
  await page.evaluate(() => document.getElementById("a11y-wide-glyphs")?.remove());
}

/** The banner must keep saying, on every page, that Whippet is an experiment made out of curiosity about AI. */
async function checkBanner(page: Page, where: string): Promise<void> {
  const text = (await page.locator('aside[aria-label="Project status"]').textContent()) ?? "";
  if (!/experiment/i.test(text) || !/curiosity/i.test(text) || !/\bAI\b/.test(text)) {
    fail(where, "the project status banner no longer says it is an experiment made out of curiosity about AI");
  }
}

/** The theme toggle works from the keyboard, says its state and remembers the choice. */
async function checkThemeToggle(page: Page, base: string): Promise<void> {
  const where = "/ theme toggle";
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(base);
  const toggle = page.locator("#theme-toggle");
  await toggle.focus();
  await page.keyboard.press("Enter");
  const isDark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));
  if (!(await isDark())) fail(where, "Enter did not switch to the dark theme");
  if ((await toggle.getAttribute("aria-pressed")) !== "true") fail(where, "aria-pressed is not true when dark");
  await page.reload();
  if (!(await isDark())) fail(where, "the dark theme was not remembered after a reload");
  await page.evaluate(() => {
    localStorage.clear();
  });
}

/** On a small screen the "Menu" toggle opens the pages list from the keyboard, and its entries take focus. */
async function checkMenu(page: Page, base: string): Promise<void> {
  const where = "/ pages menu [360px]";
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(base);
  const summary = page.locator(".nav-menu > summary");
  if (!(await summary.isVisible())) {
    fail(where, 'the "Menu" toggle is not shown on a small screen');
    return;
  }
  await summary.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  const stop = await page.evaluate(describeFocus);
  if (stop?.kind !== "nav") fail(where, `after opening the menu, Tab went to ${stop?.label ?? "nothing"}`);
  else if (!stop.visibleFocus || !stop.onScreen) fail(where, `the first page link has no visible focus`);
  await page.setViewportSize({ width: 1280, height: 800 });
}

/** "/" focuses search, and results are reachable with Tab and show focus. */
async function checkSearch(page: Page, base: string): Promise<void> {
  const where = "/ search";
  await page.goto(base);
  await page.keyboard.press("/");
  if (!(await page.evaluate(() => document.activeElement?.id === "search-input"))) {
    fail(where, '"/" did not focus the search box');
    return;
  }
  await page.keyboard.type("slot");
  await page.locator("#search-results a").first().waitFor();
  await page.keyboard.press("Tab");
  const stop = await page.evaluate(describeFocus);
  if (!stop?.label.startsWith("a")) fail(where, `Tab from the search box went to ${stop?.label ?? "nothing"}`);
  else if (!stop.visibleFocus) fail(where, `no visible focus on search result ${stop.label}`);
}

async function main(): Promise<void> {
  if (!(await Bun.file(join(dist, "index.html")).exists())) {
    console.error("docs:a11y needs a built site: run `bun run docs:build` first.");
    process.exit(1);
  }
  const server = serveStatic(dist, 0);
  const base = server.url.href.replace(/\/$/, "");
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext()).newPage();
    for (const entry of pages) {
      for (const theme of THEMES) {
        for (const width of WIDTHS) {
          const where = `${entry.path} [${theme}, ${width}px]`;
          await page.setViewportSize({ width, height: 800 });
          await page.emulateMedia({ colorScheme: theme });
          await page.goto(base + entry.path);
          await checkAxe(page, where);
          if (width === 360) await checkOverflow(page, where);
          await checkKeyboard(page, where);
          if (theme === "light" && width === 1280) await checkBanner(page, where);
        }
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await checkThemeToggle(page, base);
    await checkSearch(page, base);
    await checkMenu(page, base);
  } finally {
    await browser.close();
    await server.stop(true);
  }

  if (failures.length > 0) {
    console.error(`docs:a11y found ${failures.length} problem(s):\n${failures.map((line) => `  ${line}`).join("\n")}`);
    process.exit(1);
  }
  console.log(`docs:a11y: ${pages.length} pages pass axe (WCAG 2.2 AA), 360px and keyboard checks in both themes`);
}

await main();
