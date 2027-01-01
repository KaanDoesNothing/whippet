/**
 * Smooth navigation in Chromium (decisions 0011 and 0310 to 0319): pages swap without a full load, the head
 * follows, persisted elements keep their state, history and scroll work, focus moves and the title is announced,
 * prefetch makes clicks instant, and everything that should load fully does. Runs under a strict Content
 * Security Policy (no `unsafe-eval`, no inline scripts or styles).
 *
 * Run with `bun run e2e` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import AxeBuilder from "@axe-core/playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import { launchBrowser, windowsWebKit } from "../../../packages/whippet/test/e2e-browser.ts";
import { startNavigationExample, type NavigationServer } from "./server";

setDefaultTimeout(30_000);

/** Retries `fn` until the matcher passes; five seconds, because a cold Chromium can be slow on CI. */
const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

let browser: Browser;
let server: NavigationServer;
let context: BrowserContext;
let page: Page;
/** Content Security Policy violations the page reported. */
let violations: string[];

beforeAll(async () => {
  browser = await launchBrowser();
  server = await startNavigationExample();
});

afterAll(async () => {
  await browser.close();
  await server.stop();
});

beforeEach(async () => {
  context = await browser.newContext();
  page = await context.newPage();
  violations = [];
  await page.exposeFunction("reportViolation", (text: string) => {
    violations.push(text);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      // Exposed by the test above; it returns a promise nobody needs to wait for.
      const report: unknown = Reflect.get(window, "reportViolation");
      if (typeof report === "function")
        Reflect.apply(report, window, [`${event.violatedDirective} ${event.blockedURI}`]);
    });
  });
  await page.goto(server.url);
  await markWindow();
});

afterEach(async () => {
  // Every test runs under the policy; nothing it did may have been blocked.
  expect(violations).toEqual([]);
  await context.close();
});

/** Marks the window; the mark survives a swap and is gone after a full load. */
async function markWindow(): Promise<void> {
  await page.evaluate(() => {
    Reflect.set(window, "whippetMark", true);
  });
}
const marked = () => page.evaluate(() => Reflect.get(window, "whippetMark") === true);
const title = () => page.title();
const heading = () => page.locator("main h1").textContent();
const requestsFor = (path: string) => server.requests.filter((request) => request.path === path);

describe("links", () => {
  test("a link swaps the page without a full load and updates title and meta", async () => {
    await page.locator("#about-link").click();
    await poll(heading).toBe("About");
    expect(await title()).toBe("About · Navigation example");
    expect(page.url()).toBe(`${server.url}about`);
    expect(await page.locator('meta[name="description"]').getAttribute("content")).toBe(
      "What the navigation example shows.",
    );
    expect(await page.locator('meta[name="description"]').count()).toBe(1);
    expect(await marked()).toBe(true);
    expect(requestsFor("/about").at(-1)?.navigate).toBe(true);
  });

  test("the new page's stylesheet applies before it shows, and leaves with it", async () => {
    await page.evaluate(() => {
      const seen: string[] = [];
      Reflect.set(window, "colors", seen);
      new MutationObserver(() => {
        const marker = document.querySelector(".about-marker");
        if (marker !== null && seen.length === 0) seen.push(getComputedStyle(marker).color);
      }).observe(document.documentElement, { childList: true, subtree: true });
    });
    await page.locator("#about-link").click();
    await poll(heading).toBe("About");
    expect(await page.evaluate(() => Reflect.get(window, "colors") as string[])).toEqual(["rgb(0, 100, 0)"]);
    await page.locator("#home-link").click();
    await poll(heading).toBe("Home");
    expect(await page.locator('link[href="/about.css"]').count()).toBe(0);
    expect(await page.locator('link[href="/site.css"]').count()).toBe(1);
  });

  test("a redirect is followed and its final URL shown", async () => {
    await page.locator("#redirect-link").click();
    await poll(heading).toBe("About");
    expect(page.url()).toBe(`${server.url}about`);
    expect(await marked()).toBe(true);
  });

  test("data-reload, non-HTML answers and POST forms load fully", async () => {
    await page.locator("#reload-link").click();
    await poll(heading).toBe("About");
    expect(await marked()).toBe(false);

    await page.goto(server.url);
    await markWindow();
    await page.locator("#json-link").click();
    await poll(() => page.url()).toBe(`${server.url}data`);
    expect(await marked()).toBe(false);

    await page.goto(server.url);
    await markWindow();
    const before = violations.length;
    await page.locator("#post button").click();
    await page.waitForLoadState();
    await poll(() => marked().catch(() => false)).toBe(false);
    // The example answers the POST with plain text, which WebKit shows in a `<pre style>` of its own that the
    // policy refuses. That is the browser's viewer, not the app (decision 0845).
    violations = [
      ...violations.slice(0, before),
      ...violations.slice(before).filter((text) => text !== "style-src-attr inline"),
    ];
  });

  test("a hash link on the same page only scrolls", async () => {
    const before = server.requests.length;
    await page.locator("#hash-link").click();
    await poll(() => page.url()).toBe(`${server.url}#bottom`);
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(1000);
    // No page was fetched. The runtime may still be loading its own lazy chunks, later in some browsers than in
    // others (decision 0845).
    expect(server.requests.slice(before).filter((request) => !request.path.startsWith("/_whippet/"))).toEqual([]);
    expect(await marked()).toBe(true);
  });

  test("a new build loads the next page fully", async () => {
    await server.deploy("second");
    try {
      await page.locator("#about-link").click();
      await poll(heading).toBe("About");
      await poll(() => marked().catch(() => false)).toBe(false);
    } finally {
      await server.deploy("first");
    }
  });
});

describe("forms", () => {
  test("a GET form navigates in place with its fields in the URL", async () => {
    await page.getByLabel("Search").fill("cats & dogs");
    await page.getByRole("button", { name: "Search" }).click();
    await poll(() => page.locator("#results").textContent()).toBe("Results for “cats & dogs”");
    expect(page.url()).toBe(`${server.url}search?q=cats+%26+dogs`);
    expect(await marked()).toBe(true);
  });
});

describe("persisted elements and live components", () => {
  test("the player keeps its element and its state, and keeps working", async () => {
    await page.locator("#inc").click();
    await poll(() => page.locator("#count").textContent()).toBe("1");
    await page.evaluate(() => {
      Reflect.set(window, "player", document.querySelector("#player"));
    });
    await page.locator("#about-link").click();
    await poll(heading).toBe("About");
    expect(await page.evaluate(() => document.querySelector("#player") === Reflect.get(window, "player"))).toBe(true);
    expect(await page.locator("#count").textContent()).toBe("1");
    await page.locator("#inc").click();
    await poll(() => page.locator("#count").textContent()).toBe("2");
    // Back to a page from the cache: the persisted player still wins over the cached copy.
    await page.goBack();
    await poll(heading).toBe("Home");
    expect(await page.locator("#count").textContent()).toBe("2");
    await page.locator("#inc").click();
    await poll(() => page.locator("#count").textContent()).toBe("3");
  });
});

describe("components that leave the page", () => {
  // Leaving this page mid-request crashes Playwright's WebKit on Windows, not WebKit on Linux (decision 0845).
  test.skipIf(windowsWebKit())("stop when a navigation removes them: no more effects or window listeners", async () => {
    await page.goto(`${server.url}pings`);
    await markWindow();
    const ping = () =>
      page.evaluate(() => {
        window.dispatchEvent(new Event("ping"));
      });
    const clientPings = () =>
      page.evaluate(() => JSON.parse(sessionStorage.getItem("whippet:store:pings") ?? "{}") as { count?: number });
    await ping();
    await poll(() => page.locator("#live-pings").textContent()).toBe("1");
    await poll(clientPings).toEqual({ count: 1 });
    const sent = () => server.requests.filter((request) => request.path === "/_whippet").length;
    const before = sent();
    await page.locator("#about-link").click();
    await poll(heading).toBe("About");
    expect(await marked()).toBe(true);
    await ping();
    await ping();
    await Bun.sleep(300);
    // The removed live component sends nothing, and the removed client component no longer counts.
    expect(sent()).toBe(before);
    expect(await clientPings()).toEqual({ count: 1 });
    // The persisted player was not released: it still works.
    await page.locator("#inc").click();
    await poll(() => page.locator("#count").textContent()).toBe("1");
  });
});

describe("history", () => {
  test("back and forward restore the page and its scroll position", async () => {
    await page.locator("#bottom-about").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const left = await page.evaluate(() => scrollY);
    expect(left).toBeGreaterThan(1000);
    await page.locator("#bottom-about").click();
    await poll(heading).toBe("About");
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await page.goBack();
    await poll(heading).toBe("Home");
    await poll(() => page.evaluate(() => scrollY)).toBe(left);
    await page.goForward();
    await poll(heading).toBe("About");
    expect(await title()).toBe("About · Navigation example");
    expect(await marked()).toBe(true);
  });

  test("back to a page that left the cache fetches it again", async () => {
    await page.locator("#about-link").click();
    await poll(heading).toBe("About");
    await page.reload();
    await markWindow();
    await page.goBack();
    await poll(heading).toBe("Home");
  });
});

describe("accessibility", () => {
  test("focus moves to the main heading and the title is announced", async () => {
    await page.locator("#about-link").focus();
    await page.keyboard.press("Enter");
    await poll(heading).toBe("About");
    await poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe("About");
    await poll(() => page.locator("[data-whippet-announcer]").textContent()).toBe("About · Navigation example");
    expect(await page.locator("[data-whippet-announcer]").getAttribute("aria-live")).toBe("polite");
  });

  test("a slow page shows the progress bar after 150 ms and marks the page busy", async () => {
    await page.locator("#slow-link").click();
    await poll(() => page.locator("[data-whippet-progress]").count()).toBe(1);
    expect(await page.locator("html").getAttribute("aria-busy")).toBe("true");
    await poll(heading).toBe("Slow");
    await poll(() => page.locator("[data-whippet-progress]").count()).toBe(0);
    expect(await page.locator("html").getAttribute("aria-busy")).toBeNull();
  });

  test("navigated pages pass axe", async () => {
    for (const link of ["#about-link", "#home-link"]) {
      await page.locator(link).click();
      await page.waitForFunction(() => document.documentElement.getAttribute("aria-busy") === null);
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(results.violations.map((violation) => violation.id)).toEqual([]);
    }
  });
});

describe("prefetch", () => {
  test("hovering a link fetches it, and the click then needs no request", async () => {
    await page.locator("#prefetch-link").hover();
    await poll(() => requestsFor("/fast").length).toBe(1);
    await page.locator("#prefetch-link").click();
    await poll(heading).toBe("Fast");
    expect(requestsFor("/fast").length).toBe(1);
    expect(await marked()).toBe(true);
  });
});

describe("streamed pages (decision 0775)", () => {
  const figures = () => page.locator("#figures li").allTextContents();
  const chunksLeft = () => page.locator("template[data-w-chunk]").count();

  test("the pending content shows at once, then the late content swaps in, components and all", async () => {
    const start = Date.now();
    await page.locator("#report-link").click();
    await poll(heading).toBe("Report");
    const shown = Date.now() - start;
    // The figures take 800 ms; the shell is on screen long before.
    expect(shown).toBeLessThan(600);
    expect(await page.locator("main > #figures-pending").isVisible()).toBe(true);
    expect(await page.locator("#figures").count()).toBe(0);
    expect(await page.locator("html").getAttribute("aria-busy")).toBeNull();
    // Focus and announcement follow the shell, as for any page.
    await poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe("Report");
    await poll(() => page.locator("[data-whippet-announcer]").textContent()).toBe("Report · Navigation example");
    // A failed load shows its @catch branch.
    await poll(() => page.locator("main > #extra-failed").isVisible()).toBe(true);
    await poll(figures).toEqual(["Visitors: 1,204", "Sign-ups: 37", "Took 800 ms"]);
    expect(await page.locator("#figures-pending").count()).toBe(0);
    expect(await chunksLeft()).toBe(0);
    // In the place the template wrote it: between the intro and the failed load.
    const order = await page.locator("main > *").evaluateAll((nodes) => nodes.map((node) => node.id));
    expect(order.slice(0, 4)).toEqual(["", "intro", "figures", "extra-failed"]);
    expect(await page.locator("body").getAttribute("data-w-streaming")).toBeNull();
    expect(await marked()).toBe(true);
    // The client component in the late content hydrated from the server's fetch: the browser never asked.
    expect(await page.locator("#greeting").textContent()).toBe("Hello from the server");
    expect(requestsFor("/api/greeting")).toEqual([]);
    // The live component in the late content connected.
    await page.locator("#like").click();
    await poll(() => page.locator("#likes").textContent()).toBe("1");
  });

  // Leaving this page mid-request crashes Playwright's WebKit on Windows, not WebKit on Linux (decision 0845).
  test.skipIf(windowsWebKit())(
    "a navigation while late content arrives applies none of it to the next page",
    async () => {
      await page.locator("#report-link").click();
      await poll(heading).toBe("Report");
      await page.locator("#about-link").click();
      await poll(heading).toBe("About");
      await page.waitForTimeout(1000);
      expect(await page.locator("#figures, #extra-failed, #figures-pending").count()).toBe(0);
      expect(await chunksLeft()).toBe(0);
      expect(await heading()).toBe("About");

      // Two streamed pages with the same block ids: only the second one's content lands.
      await page.locator("#report-link").click();
      await poll(heading).toBe("Report");
      await page.locator("#report-fast").click();
      await poll(() => page.url()).toBe(`${server.url}report?delay=100`);
      await poll(figures).toEqual(["Visitors: 1,204", "Sign-ups: 37", "Took 100 ms"]);
      await page.waitForTimeout(1000);
      expect(await figures()).toEqual(["Visitors: 1,204", "Sign-ups: 37", "Took 100 ms"]);
      expect(await page.locator("#figures").count()).toBe(1);
      expect(await marked()).toBe(true);
    },
  );

  // Leaving this page mid-request crashes Playwright's WebKit on Windows, not WebKit on Linux (decision 0845).
  test.skipIf(windowsWebKit())(
    "back and forward: a whole page comes from the cache, one left early is fetched again",
    async () => {
      await page.locator("#report-link").click();
      await poll(figures).toHaveLength(3);
      await page.locator("#about-link").click();
      await poll(heading).toBe("About");
      const fetched = requestsFor("/report").length;
      await page.goBack();
      await poll(heading).toBe("Report");
      expect(await figures()).toHaveLength(3);
      expect(requestsFor("/report").length).toBe(fetched);
      await page.goForward();
      await poll(heading).toBe("About");

      // Left before its figures arrived: the copy would keep the pending message, so the way back asks again.
      await page.locator("#report-link").click();
      await poll(heading).toBe("Report");
      await page.locator("#home-link").click();
      await poll(heading).toBe("Home");
      const before = requestsFor("/report").length;
      await page.goBack();
      await poll(heading).toBe("Report");
      await poll(figures).toHaveLength(3);
      expect(requestsFor("/report").length).toBe(before + 1);
      expect(await marked()).toBe(true);
    },
  );

  test("navigated streamed pages pass axe", async () => {
    await page.locator("#report-link").click();
    await poll(figures).toHaveLength(3);
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  });

  test("without JavaScript the shell shows with the pending message", async () => {
    const plain = await browser.newContext({ javaScriptEnabled: false });
    try {
      const tab = await plain.newPage();
      await tab.goto(server.url);
      await tab.locator("#report-link").click();
      await poll(() => tab.locator("main h1").textContent()).toBe("Report");
      await tab.waitForLoadState("load");
      expect(await tab.locator("main > #figures-pending").isVisible()).toBe(true);
      expect(await tab.locator("#figures").count()).toBe(0);
    } finally {
      await plain.close();
    }
  });
});

describe("streamed pages: landing, prefetch and chunks (decisions 0800 to 0804 and 0809)", () => {
  const chapters = () => page.locator("section.tall h2").allTextContents();
  const where = () => page.evaluate(() => ({ y: Math.round(scrollY), focused: document.activeElement?.id ?? "" }));

  beforeEach(async () => {
    // A short window, so the late content is far below the shell.
    await page.setViewportSize({ width: 800, height: 400 });
    await page.locator("#about-link").click();
    await poll(heading).toBe("About");
  });

  test("a #hash target in late content is scrolled to and focused when it arrives", async () => {
    await page.locator("#chapters-end-link").click();
    await poll(heading).toBe("Chapters");
    // The shell has no such element: focus goes to the heading meanwhile.
    expect(await page.locator("#chapters-pending").isVisible()).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Chapters");
    await poll(chapters).toEqual(["Chapter one", "Chapter two"]);
    await poll(where).toMatchObject({ focused: "chapters-end" });
    expect((await where()).y).toBeGreaterThan(4000);
    expect(page.url()).toBe(`${server.url}chapters#chapters-end`);
    expect(await marked()).toBe(true);
  });

  test("…but not after the visitor scrolled meanwhile", async () => {
    await page.locator("#chapters-end-link").click();
    await poll(heading).toBe("Chapters");
    // Navigation scrolled to the heading, as the target is missing; the visitor scrolls on from there.
    const start = (await where()).y;
    await page.mouse.move(200, 200);
    await page.mouse.wheel(0, 300);
    await poll(async () => (await where()).y).toBe(start + 300);
    await poll(chapters).toHaveLength(2);
    await page.waitForTimeout(300);
    expect(await where()).toMatchObject({ y: start + 300, focused: "" });
  });

  test("on a full load the browser goes to the target, unless the visitor scrolled meanwhile", async () => {
    await page.goto(`${server.url}chapters#chapters-end`);
    await poll(() => page.evaluate(() => document.querySelector(":target")?.id)).toBe("chapters-end");
    expect((await where()).y).toBeGreaterThan(4000);

    await page.goto(`${server.url}chapters?delay=1000#chapters-end`, { waitUntil: "commit" });
    await page.locator("#chapters-pending").waitFor();
    await page.mouse.move(200, 200);
    await page.mouse.wheel(0, 300);
    await page.waitForLoadState("load");
    expect(await chapters()).toHaveLength(2);
    await page.waitForTimeout(300);
    expect((await where()).y).toBe(300);
    // The target keeps its id; only the browser's jump to it was skipped.
    expect(await page.locator("#chapters-end").count()).toBe(1);
  });

  test("back to a page fetched again restores its scroll position once the late content is tall enough", async () => {
    await page.locator("#chapters-link").click();
    await poll(chapters).toHaveLength(2);
    await page.locator("#chapters-about").scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const left = await page.evaluate(() => scrollY);
    expect(left).toBeGreaterThan(4000);
    await page.locator("#chapters-about").click();
    await poll(heading).toBe("About");
    // A full load empties navigation's cache: the way back fetches the page again, streamed.
    await page.reload();
    await page.goBack();
    await poll(heading).toBe("Chapters");
    expect(await page.locator("#chapters-pending").count()).toBe(1);
    await poll(chapters).toHaveLength(2);
    await poll(() => page.evaluate(() => scrollY)).toBe(left);

    // The same, but the visitor scrolls before the chapters arrive: their position wins.
    await page.locator("#chapters-about").click();
    await poll(heading).toBe("About");
    await page.reload();
    await page.goBack();
    await poll(heading).toBe("Chapters");
    await page.mouse.move(200, 200);
    await page.mouse.wheel(0, -200);
    const scrolled = await page.evaluate(() => scrollY);
    await poll(chapters).toHaveLength(2);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => scrollY)).toBeLessThan(left);
    expect(await page.evaluate(() => scrollY)).toBeLessThanOrEqual(scrolled);
  });

  test("an unclicked prefetch of a streamed page lets its response go; a click then fetches it again", async () => {
    const slow = "/chapters?delay=6000";
    await page.locator("#chapters-slow-link").hover();
    await poll(() => requestsFor(slow).length).toBe(1);
    await page.mouse.move(0, 0);
    // Released a few seconds after its shell, long before the chapters are ready; the server sees the client go.
    await expect.poll(() => server.aborted.includes(slow), { timeout: 6000 }).toBe(true);
    await page.locator("#chapters-slow-link").click();
    await poll(heading).toBe("Chapters");
    expect(requestsFor(slow).length).toBe(2);
    expect(await marked()).toBe(true);

    // Clicked soon after the hover, the prefetched response is used, late content and all.
    await page.locator("#about-link").click();
    await poll(heading).toBe("About");
    const before = requestsFor("/chapters").length;
    await page.locator("#chapters-link").hover();
    await poll(() => requestsFor("/chapters").length).toBe(before + 1);
    await page.locator("#chapters-link").click();
    await poll(chapters).toHaveLength(2);
    expect(requestsFor("/chapters").length).toBe(before + 1);
  });

  test("the late chunk is loaded by a prefetch, never after the click, and preloaded by streamed pages", async () => {
    const chunkRequests = (from: number) =>
      server.requests
        .slice(from)
        .map((request) => request.path)
        .filter((path) => path.startsWith("/_whippet/navigate/"));
    // The About page does not stream and has not loaded the chunk; hovering a link to a streamed page does.
    expect(await page.locator('link[rel="modulepreload"]').count()).toBe(0);
    const hovered = server.requests.length;
    await page.locator("#chapters-link").hover();
    await poll(() => chunkRequests(hovered).length).toBe(1);
    const late = chunkRequests(hovered)[0] ?? "";
    expect(await (await fetch(new URL(late, server.url))).text()).toContain("<!--w:s-->");
    const clicked = server.requests.length;
    await page.locator("#chapters-link").click();
    await poll(chapters).toHaveLength(2);
    expect(chunkRequests(clicked)).toEqual([]);

    // A streamed page links it as a module preload: its links likely lead to streamed pages too.
    await page.goto(`${server.url}chapters`);
    expect(await page.locator(`link[rel="modulepreload"][href="${late}"]`).count()).toBe(1);
  });

  test("an author's script inside late content runs once, on a full load and after a navigation", async () => {
    const runs = () => page.locator("html").getAttribute("data-late-runs");
    await page.locator("#chapters-link").click();
    await poll(chapters).toHaveLength(2);
    await poll(runs).toBe("1");
    await page.goto(`${server.url}chapters`);
    await poll(chapters).toHaveLength(2);
    await poll(runs).toBe("1");
    await page.waitForTimeout(300);
    expect(await runs()).toBe("1");
  });
});

describe("without JavaScript", () => {
  test("links and forms work as plain HTML", async () => {
    const plain = await browser.newContext({ javaScriptEnabled: false });
    try {
      const tab = await plain.newPage();
      await tab.goto(server.url);
      await tab.locator("#about-link").click();
      await poll(() => tab.locator("main h1").textContent()).toBe("About");
      await tab.goto(server.url);
      await tab.getByLabel("Search").fill("cats");
      await tab.getByRole("button", { name: "Search" }).click();
      await poll(() => tab.locator("#results").textContent()).toBe("Results for “cats”");
      expect(requestsFor("/search?q=cats").at(-1)?.navigate).toBe(false);
    } finally {
      await plain.close();
    }
  });
});

describe("Content Security Policy", () => {
  test("the policy has no unsafe-eval or unsafe-inline, and navigation works under it", async () => {
    const response = await page.request.get(server.url);
    const policy = response.headers()["content-security-policy"] ?? "";
    expect(policy).toContain("script-src 'self'");
    expect(policy).not.toContain("unsafe");
    await page.locator("#about-link").click();
    await poll(heading).toBe("About");
    await page.locator("#slow-link").click();
    await poll(heading).toBe("Slow");
    expect(await marked()).toBe(true);
  });
});
