/**
 * The admin example's checklist from the brief, item by item, in Chromium (milestone 7, the brief's milestone 5).
 * The server is the brief's `server.ts`, run in this process (./server.ts), so tests can change sessions, roles
 * and orders behind the browser's back through the example's own `db.ts`, as another person would.
 *
 * Every page is served with a Content Security Policy without `unsafe-eval` or inline scripts (decision 0363),
 * added on the way to the browser because the brief's `server.ts` stays as written; a violation fails the test.
 *
 * Run with `bun run e2e` (Chromium once: `bunx playwright install chromium`).
 * `WHIPPET_E2E_BROWSER=firefox` or `webkit` runs it in another browser (decision 0845).
 */
import AxeBuilder from "@axe-core/playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type Browser, type BrowserContext, type Page } from "playwright";
import {
  launchBrowser,
  pressFromKeyboard,
  recordViolations,
  windowsWebKit,
} from "../../../packages/whippet/test/e2e-browser.ts";
import { db, findUser, getSettings, listUsers, saveUser, type Role, type SortKey } from "../db";
import { ADMIN_EMAIL, ADMIN_PASSWORD, startAdmin, type AdminServer } from "./server";

setDefaultTimeout(60_000);

/** Retries `fn` until the matcher passes; five seconds, because a cold Chromium can be slow on CI. */
const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 5000 });

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

let browser: Browser;
let server: AdminServer;
/** Every context a test opened; closed after it. */
let contexts: BrowserContext[] = [];
/** Content Security Policy violations the pages of the current test reported. */
let violations: string[] = [];

/**
 * The policy the admin pages run under: scripts only from the app, no `unsafe-eval`. Styles allow `unsafe-inline`
 * only because development inlines component styles (decision 0152), as in the todo example.
 */
const POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'";

/** Adds {@link POLICY} to every page the context loads from the example (GET documents; redirects pass as they are). */
async function enforcePolicy(context: BrowserContext): Promise<void> {
  await context.route(`${server.url}/**`, async (route) => {
    const request = route.request();
    if (request.resourceType() !== "document" || request.method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch({ maxRedirects: 0 });
    // Playwright's WebKit cannot fulfil with a redirect (decision 0845). A redirect has no page for the policy to
    // cover, so it is sent again unchanged; the browser then follows it through this route.
    if (response.status() >= 300 && response.status() < 400) {
      await route.continue();
      return;
    }
    await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": POLICY } });
  });
}

beforeAll(async () => {
  browser = await launchBrowser();
  server = await startAdmin();
});

afterAll(async () => {
  await browser.close();
});

afterEach(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  contexts = [];
  // Nothing any test did may have been blocked by the policy.
  expect(violations).toEqual([]);
  violations = [];
});

const url = (path: string) => `${server.url}${path}`;

/** A user made for one test, so tests never depend on each other's changes to the seed. */
function addUser(name: string, role: Role): { id: number; email: string } {
  const email = `${name.toLowerCase().replaceAll(" ", ".")}.${crypto.randomUUID().slice(0, 8)}@example.com`;
  saveUser({ id: null, name, email, role });
  // bun:sqlite types rows as unknown; this query selects one integer column.
  const row = db.query("SELECT id FROM users WHERE email = $email").get({ email }) as { id: number } | null;
  if (row === null) throw new Error(`${name} was not saved`);
  return { id: row.id, email };
}

const adminId = (): number => {
  // The seeded admin always exists; bun:sqlite types rows as unknown.
  const row = db.query("SELECT id FROM users WHERE email = $email").get({ email: ADMIN_EMAIL }) as { id: number };
  return row.id;
};

/** A new browser visitor signed in as `email` (a real session from auth.ts), on `path`. */
async function visit(
  email: string | null,
  path: string,
  options: Parameters<Browser["newContext"]>[0] = {},
): Promise<Page> {
  const context = await browser.newContext(options);
  contexts.push(context);
  await enforcePolicy(context);
  if (email !== null) {
    const token = await server.sessionFor(email);
    await context.addCookies([{ name: "session", value: token, url: server.url, httpOnly: true, sameSite: "Lax" }]);
  }
  await recordViolations(context, (text) => violations.push(text));
  const page = await context.newPage();
  await page.goto(url(path));
  return page;
}

const pathOf = (page: Page) => new URL(page.url()).pathname;
const snapshotOf = async (page: Page): Promise<string> =>
  (await page.locator("[data-whippet]").first().getAttribute("data-whippet")) ?? "";

/** Posts an action from inside `page`, so the request carries its cookie, origin and fetch metadata. */
async function forge(page: Page, body: object): Promise<{ status: number; body: Record<string, unknown> }> {
  return page.evaluate(async (payload) => {
    const response = await fetch("/_whippet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    // The endpoint always answers JSON; the test reads it as a plain record.
    const parsed = (await response.json()) as Record<string, unknown>;
    return { status: response.status, body: parsed };
  }, body);
}

/** Holds every action request `ms` milliseconds before it reaches the server: a slow connection. */
async function slowActions(page: Page, ms: number): Promise<void> {
  await page.route("**/_whippet", async (route) => {
    await Bun.sleep(ms);
    await route.continue();
  });
}

/**
 * Axe's WCAG 2.2 AA problems on the page, one line per element. The one known problem of the brief's own markup
 * is left out, and only on the elements it is about: the chart's columns put `aria-label` on a `div` without a
 * role (decision 0324). Everything else on every page must be clean.
 */
async function axeProblems(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return results.violations.flatMap((violation) =>
    violation.nodes
      .filter((node) => !(violation.id === "aria-prohibited-attr" && node.html.startsWith('<div class="band"')))
      .map((node) => `${violation.id}: ${node.target.join(" ")}`),
  );
}

const rowNames = (page: Page) => page.locator("tbody tr td:first-child:not(.empty)").allTextContents();
const userRow = (page: Page, name: string) => page.locator("tbody tr", { has: page.getByRole("cell", { name }) });

describe("sign-in works without JavaScript; wrong details show one generic error", () => {
  test("the form signs in and out with JavaScript disabled", async () => {
    const page = await visit(null, "/login", { javaScriptEnabled: false });
    await page.getByLabel("Email").fill(ADMIN_EMAIL);
    await page.getByLabel("Password").fill(ADMIN_PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL(url("/admin"));
    expect(await page.getByRole("heading", { level: 1 }).textContent()).toBe("Overview");
    // Pages still render on the server without the runtime: the users table is there.
    await page.goto(url("/admin/users"));
    expect((await rowNames(page)).length).toBe(10);
    await page.getByRole("button", { name: "Log out" }).click();
    await page.waitForURL(url("/login"));
    await page.goto(url("/admin"));
    expect(pathOf(page)).toBe("/login");
  });

  test.each([
    ["a wrong password", ADMIN_EMAIL, "wrong-password"],
    ["an unknown email", "nobody@example.com", ADMIN_PASSWORD],
    ["a user without a password", "staff1@example.com", ""],
  ])("%s shows the same single message", async (_, email, password) => {
    const page = await visit(null, "/login", { javaScriptEnabled: false });
    await page.getByLabel("Email").fill(email);
    // `required` stops an empty password in the browser, so the empty case is posted as the form would be.
    if (password === "") {
      const response = await page.request.post(url("/login"), { form: { email, password: "x" } });
      expect(response.status()).toBe(401);
      await page.setContent(await response.text());
    } else {
      await page.getByLabel("Password").fill(password);
      const [response] = await Promise.all([
        page.waitForResponse(url("/login")),
        page.getByRole("button", { name: "Log in" }).click(),
      ]);
      expect(response.status()).toBe(401);
    }
    const alerts = page.getByRole("alert");
    // The answer may still be becoming the page when its response arrives (WebKit, decision 0845).
    await poll(() => alerts.count()).toBe(1);
    expect(await alerts.textContent()).toBe("Wrong email or password.");
    expect(await page.context().cookies()).toEqual([]);
  });
});

describe("staff cannot open Users or Settings, and cannot call their actions directly", () => {
  test("the pages send staff back to the overview and the menu leaves them out", async () => {
    const staff = addUser("Staff Pages", "staff");
    const page = await visit(staff.email, "/admin");
    const nav = page.getByRole("navigation", { name: "Main" });
    expect(await nav.getByRole("link").allTextContents()).toEqual(["Overview", "Orders"]);
    for (const path of ["/admin/users", "/admin/settings"]) {
      const response = await page.goto(url(path));
      expect(pathOf(page)).toBe("/admin");
      // A redirect from the server, not a page that sent the browser on. (The redirect's own `response()` was
      // checked before, but that is an unawaited promise: always defined, and in Firefox it never settles.)
      expect(response?.request().redirectedFrom()?.url()).toBe(url(path));
      expect(await page.getByRole("heading", { level: 1 }).textContent()).toBe("Overview");
    }
    // Orders is theirs.
    await page.goto(url("/admin/orders"));
    expect(await page.getByRole("heading", { level: 1 }).textContent()).toBe("Orders");
  });

  test("an admin's snapshot is refused from a staff session, for every action", async () => {
    const victim = addUser("Forge Victim", "staff");
    const staff = addUser("Staff Forger", "staff");
    const before = getSettings();
    const admin = await visit(ADMIN_EMAIL, "/admin/users");
    const usersSnapshot = await snapshotOf(admin);
    await admin.goto(url("/admin/settings"));
    const settingsSnapshot = await snapshotOf(admin);

    const page = await visit(staff.email, "/admin/orders");
    const attempts = [
      { snapshot: usersSnapshot, action: "remove", args: [victim.id] },
      { snapshot: usersSnapshot, action: "create", args: [] },
      { snapshot: usersSnapshot, action: "edit", args: [victim.id] },
      {
        snapshot: usersSnapshot,
        bindings: {},
        action: "save",
        args: [],
      },
      {
        snapshot: settingsSnapshot,
        bindings: { "form.storeName": "Hacked", "form.maintenance": true },
        action: "save",
        args: [],
      },
    ];
    for (const attempt of attempts) {
      const result = await forge(page, attempt);
      expect(result.status).toBe(403);
      expect(result.body.html).toBeUndefined();
    }
    expect(findUser(victim.id)?.name).toBe("Forge Victim");
    expect(getSettings()).toEqual(before);
  });

  test("a staff snapshot cannot reach the Users actions, and a changed snapshot is refused", async () => {
    const victim = addUser("Forge Victim Two", "staff");
    const staff = addUser("Staff Forger Two", "staff");
    const page = await visit(staff.email, "/admin/orders");
    const own = await snapshotOf(page);
    // Their own Orders snapshot has no `remove`.
    expect((await forge(page, { snapshot: own, action: "remove", args: [victim.id] })).status).toBe(400);

    // Rewriting the snapshot to name the Users component breaks its signature.
    const [payload = "", signature = ""] = own.split(".");
    // A snapshot's payload is a JSON object (decision 0181).
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString()) as Record<string, unknown>;
    const rewritten = Buffer.from(JSON.stringify({ ...decoded, c: "examples/admin/views/Users" })).toString(
      "base64url",
    );
    const result = await forge(page, { snapshot: `${rewritten}.${signature}`, action: "remove", args: [victim.id] });
    expect(result.status).toBe(400);
    expect(findUser(victim.id)).not.toBeNull();
  });

  test("a staff member signed in as an admin earlier keeps no admin powers in old snapshots", async () => {
    // Same identity, so the snapshot is accepted; the guard runs again and refuses.
    const demoted = addUser("Former Admin", "admin");
    const victim = addUser("Forge Victim Three", "staff");
    const page = await visit(demoted.email, "/admin/users");
    const snapshot = await snapshotOf(page);
    db.query("UPDATE users SET role = 'staff' WHERE id = $id").run({ id: demoted.id });
    const result = await forge(page, { snapshot, action: "remove", args: [victim.id] });
    expect(result).toEqual({ status: 200, body: { redirect: "/admin" } });
    expect(findUser(victim.id)).not.toBeNull();
  });
});

describe("losing a session or role takes effect on the very next action", () => {
  test("a deleted session: the next click lands on the login page and changes nothing", async () => {
    const admin = addUser("Session Loser", "admin");
    const victim = addUser("Session Victim", "staff");
    const page = await visit(admin.email, "/admin/users");
    await page.getByLabel("Search").fill("Session Victim");
    await poll(() => rowNames(page)).toEqual(["Session Victim"]);

    db.query("DELETE FROM sessions WHERE userId = $id").run({ id: admin.id });
    await userRow(page, "Session Victim").getByRole("button", { name: "Delete" }).click();
    await userRow(page, "Session Victim").getByRole("button", { name: "Confirm delete" }).click();
    await page.waitForURL(url("/login"));
    expect(findUser(victim.id)).not.toBeNull();
  });

  test("a removed admin role: the next action goes to the overview and changes nothing", async () => {
    const admin = addUser("Role Loser", "admin");
    const victim = addUser("Role Victim", "staff");
    const before = getSettings();
    const page = await visit(admin.email, "/admin/users");
    await page.getByLabel("Search").fill("Role Victim");
    await poll(() => rowNames(page)).toEqual(["Role Victim"]);

    db.query("UPDATE users SET role = 'staff' WHERE id = $id").run({ id: admin.id });
    await userRow(page, "Role Victim").getByRole("button", { name: "Delete" }).click();
    await userRow(page, "Role Victim").getByRole("button", { name: "Confirm delete" }).click();
    await page.waitForURL(url("/admin"));
    expect(findUser(victim.id)).not.toBeNull();

    // The same on Settings: open as admin, lose the role, save.
    db.query("UPDATE users SET role = 'admin' WHERE id = $id").run({ id: admin.id });
    await page.goto(url("/admin/settings"));
    await page.getByLabel("Store name").fill("Changed After Demotion");
    db.query("UPDATE users SET role = 'staff' WHERE id = $id").run({ id: admin.id });
    await page.getByRole("button", { name: "Save settings" }).click();
    await page.waitForURL(url("/admin"));
    expect(getSettings()).toEqual(before);
  });

  test("a deleted account: the next action on Orders goes to the login page", async () => {
    const staff = addUser("Deleted Staff", "staff");
    const page = await visit(staff.email, "/admin/orders");
    db.query("DELETE FROM users WHERE id = $id").run({ id: staff.id });
    await page.getByRole("button", { name: "Next" }).click();
    await page.waitForURL(url("/login"));
  });
});

describe("search keeps focus and text while results update, even on a slow connection", () => {
  test("typing on while answers are slow", async () => {
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    await slowActions(page, 700);
    const search = page.getByLabel("Search");
    await search.click();
    await page.keyboard.type("Staff", { delay: 40 });
    // The debounced request is now on its way; keep typing while it is slow.
    await Bun.sleep(450);
    await page.keyboard.type(" 2", { delay: 120 });
    await Bun.sleep(150);
    expect(await search.inputValue()).toBe("Staff 2");
    expect(await search.evaluate((element) => element === document.activeElement)).toBe(true);

    const expected = listUsers({ q: "Staff 2", role: "all", sort: "name", descending: false, page: 1 }).rows.map(
      (user) => user.name,
    );
    expect(expected.length).toBeGreaterThan(1);
    await expect.poll(() => rowNames(page), { timeout: 10_000 }).toEqual(expected);
    expect(await search.inputValue()).toBe("Staff 2");
    expect(await search.evaluate((element) => element === document.activeElement)).toBe(true);
    // The caret stays at the end, where the typing was.
    expect(
      await search.evaluate((element) => (element instanceof HTMLInputElement ? element.selectionStart : null)),
    ).toBe(7);
  });

  test("the role filter is kept while a search answer arrives", async () => {
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    await slowActions(page, 500);
    await page.getByLabel("Search").fill("Demo");
    await page.getByLabel("Role").selectOption("admin");
    await expect.poll(() => rowNames(page), { timeout: 10_000 }).toEqual(["Demo Admin"]);
    expect(await page.getByLabel("Search").inputValue()).toBe("Demo");
    expect(await page.getByLabel("Role").inputValue()).toBe("admin");
  });
});

describe("sorting, filters and paging combine correctly", () => {
  /** What the table must show, straight from db.ts. */
  const expected = (query: { q: string; role: Role | "all"; sort: SortKey; descending: boolean; page: number }) => {
    const result = listUsers(query);
    return { names: result.rows.map((user) => user.name), pager: `Page ${result.page} of ${result.pages}` };
  };
  const pager = (page: Page) =>
    page
      .getByRole("navigation", { name: "Pages" })
      .locator("span")
      .textContent()
      .then((text) => text?.split(" · ")[0]);

  test("role, sort direction and pages together", async () => {
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    const check = async (query: Parameters<typeof expected>[0]) => {
      const want = expected(query);
      await poll(() => rowNames(page)).toEqual(want.names);
      expect(await pager(page)).toBe(want.pager);
    };
    await check({ q: "", role: "all", sort: "name", descending: false, page: 1 });

    await page.getByLabel("Role").selectOption("staff");
    await check({ q: "", role: "staff", sort: "name", descending: false, page: 1 });

    await page.getByRole("button", { name: "Next" }).click();
    await check({ q: "", role: "staff", sort: "name", descending: false, page: 2 });

    // Sorting starts again at page 1 and keeps the filter.
    await page.getByRole("button", { name: "Email" }).click();
    await check({ q: "", role: "staff", sort: "email", descending: false, page: 1 });
    expect(await page.getByRole("columnheader", { name: "Email" }).getAttribute("aria-sort")).toBe("ascending");

    await page.getByRole("button", { name: "Email" }).click();
    await check({ q: "", role: "staff", sort: "email", descending: true, page: 1 });
    expect(await page.getByRole("columnheader", { name: "Email" }).getAttribute("aria-sort")).toBe("descending");
    expect(await page.getByRole("columnheader", { name: "Name" }).getAttribute("aria-sort")).toBeNull();

    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await check({ q: "", role: "staff", sort: "email", descending: true, page: 3 });

    // A search goes back to page 1 and keeps sort and role.
    await page.getByLabel("Search").fill("staff 1");
    await check({ q: "staff 1", role: "staff", sort: "email", descending: true, page: 1 });

    await page.getByLabel("Role").selectOption("admin");
    await check({ q: "staff 1", role: "admin", sort: "email", descending: true, page: 1 });
    expect(await page.getByText("No users match these filters.").count()).toBe(1);

    await page.getByLabel("Role").selectOption("all");
    await page.getByLabel("Search").fill("");
    await page.getByRole("button", { name: "Created" }).click();
    await check({ q: "", role: "all", sort: "createdAt", descending: false, page: 1 });
  });

  test("the pager's buttons stop at the first and last page", async () => {
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    expect(await page.getByRole("button", { name: "Previous" }).isDisabled()).toBe(true);
    const pages = listUsers({ q: "", role: "all", sort: "name", descending: false, page: 1 }).pages;
    for (let i = 1; i < pages; i++) await page.getByRole("button", { name: "Next" }).click();
    await poll(() => page.getByRole("button", { name: "Next" }).isDisabled()).toBe(true);
    expect(await pager(page)).toBe(`Page ${pages} of ${pages}`);
  });

  test("orders: the status filter and paging combine", async () => {
    const page = await visit(ADMIN_EMAIL, "/admin/orders");
    await page.getByLabel("Status").selectOption("shipped");
    await poll(() => pager(page)).toMatch(/^Page 1 of \d+$/);
    await page.getByRole("button", { name: "Next" }).click();
    await poll(() => pager(page)).toMatch(/^Page 2 of \d+$/);
    const badges = await page.locator("tbody .badge").allTextContents();
    expect(badges.length).toBe(10);
    for (const badge of badges) expect(badge).toContain("Shipped");
    await page.getByLabel("Status").selectOption("pending");
    await poll(() => pager(page)).toBe("Page 1 of 1");
  });
});

describe("the dialog traps focus, closes with Escape and returns focus to its opener", () => {
  const inDialog = (page: Page) => page.evaluate(() => document.activeElement?.closest("dialog")?.open === true);

  test("edit: Tab and Shift+Tab stay inside, Escape closes, focus goes back to Edit", async () => {
    const user = addUser("Dialog Person", "staff");
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    await page.getByLabel("Search").fill("Dialog Person");
    await poll(() => rowNames(page)).toEqual(["Dialog Person"]);
    const opener = userRow(page, "Dialog Person").getByRole("button", { name: "Edit" });
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Edit user" });
    await poll(() => dialog.isVisible()).toBe(true);
    expect(await page.getByLabel("Name").inputValue()).toBe("Dialog Person");
    expect(await page.getByLabel("Name").evaluate((element) => element === document.activeElement)).toBe(true);

    // Name, Email, Role, Cancel, Save: more presses than controls, in both directions.
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      expect(await inDialog(page)).toBe(true);
    }
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Shift+Tab");
      expect(await inDialog(page)).toBe(true);
    }
    // Everything behind it is inert to the mouse too.
    expect(await page.evaluate(() => document.querySelector("dialog")?.matches(":modal"))).toBe(true);

    await page.keyboard.press("Escape");
    await poll(() => page.locator("dialog").count()).toBe(0);
    await poll(() => opener.evaluate((element) => element === document.activeElement)).toBe(true);
    expect(findUser(user.id)?.name).toBe("Dialog Person");
  });

  test("add: Cancel closes it and focus returns to Add user", async () => {
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    const opener = page.getByRole("button", { name: "Add user" });
    await pressFromKeyboard(opener);
    await poll(() => page.getByRole("dialog", { name: "Add user" }).isVisible()).toBe(true);
    await page.getByRole("button", { name: "Cancel" }).click();
    await poll(() => page.locator("dialog").count()).toBe(0);
    await poll(() => opener.evaluate((element) => element === document.activeElement)).toBe(true);
    // Escape after a reopen works the same way.
    await opener.press("Enter");
    await poll(() => page.getByRole("dialog", { name: "Add user" }).isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await poll(() => page.locator("dialog").count()).toBe(0);
    await poll(() => opener.evaluate((element) => element === document.activeElement)).toBe(true);
  });
});

describe("invalid input shows errors beside each field and keeps what was typed", () => {
  test("users: every field's error sits under it, the text stays, and fixing it saves", async () => {
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    await page.getByRole("button", { name: "Add user" }).click();
    const dialog = page.getByRole("dialog", { name: "Add user" });
    await poll(() => dialog.isVisible()).toBe(true);
    await page.getByLabel("Name").fill("   ");
    // The browser checks `type="email"` first: no request is sent and the text stays (decision 0322).
    await page.getByLabel("Email").fill("not-an-email");
    let requests = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/_whippet")) requests += 1;
    });
    await page.getByRole("button", { name: "Save" }).click();
    await Bun.sleep(300);
    expect(requests).toBe(0);
    expect(
      await page
        .getByLabel("Email")
        .evaluate((element) => element instanceof HTMLInputElement && element.validity.valid),
    ).toBe(false);
    expect(await page.getByLabel("Email").inputValue()).toBe("not-an-email");

    // An address the browser accepts but the server does not: both fields get their own error.
    await page.getByLabel("Email").fill("ada@localhost");
    await page.getByRole("button", { name: "Save" }).click();
    await poll(() => page.locator("#name-error").textContent()).toBe("Enter a name.");
    expect(requests).toBe(1);
    expect(await page.locator("#email-error").textContent()).toBe("Enter a valid email.");
    expect(await page.getByLabel("Name").inputValue()).toBe("   ");
    expect(await page.getByLabel("Email").inputValue()).toBe("ada@localhost");
    expect(await page.getByLabel("Name").getAttribute("aria-invalid")).toBe("true");
    expect(await page.getByLabel("Email").getAttribute("aria-invalid")).toBe("true");
    expect(await page.locator("dialog").getByLabel("Role").getAttribute("aria-invalid")).toBe("false");
    // Each message follows its own field and is its description.
    const follows = await page.evaluate(() =>
      ["name-error", "email-error"].map((id) => {
        const error = document.getElementById(id);
        return error?.previousElementSibling?.querySelector("input")?.getAttribute("aria-describedby") === id;
      }),
    );
    expect(follows).toEqual([true, true]);
    expect(await dialog.isVisible()).toBe(true);

    // A taken email is the email's error only.
    await page.getByLabel("Name").fill("Valid Name");
    await page.getByLabel("Email").fill(ADMIN_EMAIL.toUpperCase());
    await page.getByRole("button", { name: "Save" }).click();
    await poll(() => page.locator("#email-error").textContent()).toBe("This email is already in use.");
    expect(await page.locator("#name-error").textContent()).toBe("");
    expect(await page.getByLabel("Name").inputValue()).toBe("Valid Name");

    const email = `valid.${crypto.randomUUID().slice(0, 8)}@example.com`;
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Save" }).click();
    await poll(() => page.locator("dialog").count()).toBe(0);
    await poll(() => page.getByRole("status").textContent()).toBe("User saved.Dismiss");
    expect(db.query("SELECT name FROM users WHERE email = $email").get({ email })).toEqual({ name: "Valid Name" });
  });

  test("settings: errors beside the field, values kept, nothing saved", async () => {
    const before = getSettings();
    const page = await visit(ADMIN_EMAIL, "/admin/settings");
    await page.getByLabel("Store name").fill("   ");
    await page.getByLabel("Support email").fill("help@localhost");
    await page.getByRole("button", { name: "Save settings" }).click();
    await poll(() => page.locator("#store-error").textContent()).toBe("Enter a store name.");
    expect(await page.getByLabel("Store name").inputValue()).toBe("   ");
    expect(await page.getByLabel("Support email").inputValue()).toBe("help@localhost");
    expect(await page.getByLabel("Store name").getAttribute("aria-invalid")).toBe("true");

    await page.getByLabel("Store name").fill("Demo Store");
    await page.getByRole("button", { name: "Save settings" }).click();
    await poll(() => page.locator("#email-error").textContent()).toBe("Enter a valid email.");
    expect(await page.locator("#store-error").textContent()).toBe("");
    expect(await page.getByLabel("Support email").inputValue()).toBe("help@localhost");
    expect(getSettings()).toEqual(before);
  });
});

describe("the user id in the edit form cannot be changed from the browser", () => {
  test("a binding to form.id, or the whole form, is refused and nobody changes", async () => {
    const editing = addUser("Id Edited", "staff");
    const target = addUser("Id Target", "staff");
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    await page.getByLabel("Search").fill("Id Edited");
    await poll(() => rowNames(page)).toEqual(["Id Edited"]);
    await userRow(page, "Id Edited").getByRole("button", { name: "Edit" }).click();
    await poll(() => page.getByRole("dialog", { name: "Edit user" }).isVisible()).toBe(true);
    const snapshot = await snapshotOf(page);
    for (const bindings of [
      { "form.id": target.id, "form.name": "Hijacked" },
      { form: { id: target.id, name: "Hijacked", email: target.email, role: "admin" } },
      { "form.id": null, "form.name": "Hijacked" },
    ]) {
      const result = await forge(page, { snapshot, bindings, action: "save", args: [] });
      expect(result.status).toBe(400);
    }
    expect(findUser(target.id)?.name).toBe("Id Target");
    expect(findUser(editing.id)?.name).toBe("Id Edited");
  });

  test("a field rewired to form.id in the page is refused too", async () => {
    const editing = addUser("Rewired Edited", "staff");
    const target = addUser("Rewired Target", "staff");
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    await page.getByLabel("Search").fill("Rewired Edited");
    await poll(() => rowNames(page)).toEqual(["Rewired Edited"]);
    await userRow(page, "Rewired Edited").getByRole("button", { name: "Edit" }).click();
    await poll(() => page.getByRole("dialog", { name: "Edit user" }).isVisible()).toBe(true);
    // What someone with the developer tools would do: point the name field at the id.
    await page.getByLabel("Name").evaluate((element) => {
      element.setAttribute("data-w-bind", "value:form.id");
    });
    await page.getByLabel("Name").fill(String(target.id));
    const [response] = await Promise.all([
      page.waitForResponse(url("/_whippet")),
      page.getByRole("button", { name: "Save" }).click(),
    ]);
    expect(response.status()).toBe(400);
    expect(findUser(target.id)?.name).toBe("Rewired Target");
    expect(findUser(editing.id)?.name).toBe("Rewired Edited");
  });

  test("a snapshot with another id in it fails its signature", async () => {
    const editing = addUser("Signed Edited", "staff");
    const target = addUser("Signed Target", "staff");
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    await page.getByLabel("Search").fill("Signed Edited");
    await poll(() => rowNames(page)).toEqual(["Signed Edited"]);
    await userRow(page, "Signed Edited").getByRole("button", { name: "Edit" }).click();
    await poll(() => page.getByRole("dialog", { name: "Edit user" }).isVisible()).toBe(true);
    const [payload = "", signature = ""] = (await snapshotOf(page)).split(".");
    // A snapshot's payload is JSON whose `s` is the state; the dialog is open, so `form` is set.
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString()) as { s: { form: { id: number } } };
    expect(decoded.s.form.id).toBe(editing.id);
    decoded.s.form.id = target.id;
    const forged = `${Buffer.from(JSON.stringify(decoded)).toString("base64url")}.${signature}`;
    const result = await forge(page, {
      snapshot: forged,
      bindings: { "form.name": "Hijacked" },
      action: "save",
      args: [],
    });
    expect(result.status).toBe(400);
    expect(findUser(target.id)?.name).toBe("Signed Target");
  });
});

describe("nobody can delete their own account or remove their own admin role", () => {
  test("deleting yourself shows a message and keeps the account", async () => {
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    await page.getByLabel("Search").fill("Demo Admin");
    await poll(() => rowNames(page)).toEqual(["Demo Admin"]);
    await userRow(page, "Demo Admin").getByRole("button", { name: "Delete" }).click();
    await userRow(page, "Demo Admin").getByRole("button", { name: "Confirm delete" }).click();
    await poll(() => page.getByRole("alert").textContent()).toBe("You cannot delete your own account.");
    expect(findUser(adminId())?.role).toBe("admin");
    // Called directly, the action refuses the same way.
    const result = await forge(page, { snapshot: await snapshotOf(page), action: "remove", args: [adminId()] });
    expect(result.status).toBe(200);
    expect(result.body.errors).toEqual({ list: "You cannot delete your own account." });
    expect(findUser(adminId())).not.toBeNull();
  });

  test("changing your own role to staff is an error beside Role", async () => {
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    await page.getByLabel("Search").fill("Demo Admin");
    await poll(() => rowNames(page)).toEqual(["Demo Admin"]);
    await userRow(page, "Demo Admin").getByRole("button", { name: "Edit" }).click();
    await poll(() => page.getByRole("dialog", { name: "Edit user" }).isVisible()).toBe(true);
    await page.locator("dialog").getByLabel("Role").selectOption("staff");
    await page.getByRole("button", { name: "Save" }).click();
    await poll(() => page.locator("#role-error").textContent()).toBe("You cannot remove your own admin role.");
    expect(await page.locator("dialog").getByLabel("Role").inputValue()).toBe("staff");
    expect(findUser(adminId())?.role).toBe("admin");
  });

  test("another admin can still be demoted and deleted", async () => {
    const other = addUser("Other Admin", "admin");
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    await page.getByLabel("Search").fill("Other Admin");
    await poll(() => rowNames(page)).toEqual(["Other Admin"]);
    await userRow(page, "Other Admin").getByRole("button", { name: "Edit" }).click();
    await poll(() => page.getByRole("dialog", { name: "Edit user" }).isVisible()).toBe(true);
    // The form shows the user's current role, so saving without touching it keeps them an admin.
    expect(await page.locator("dialog").getByLabel("Role").inputValue()).toBe("admin");
    await page.locator("dialog").getByLabel("Role").selectOption("staff");
    await page.getByRole("button", { name: "Save" }).click();
    await poll(() => page.locator("dialog").count()).toBe(0);
    expect(findUser(other.id)?.role).toBe("staff");
    await userRow(page, "Other Admin").getByRole("button", { name: "Delete" }).click();
    await userRow(page, "Other Admin").getByRole("button", { name: "Confirm delete" }).click();
    await poll(() => rowNames(page)).toEqual([]);
    expect(findUser(other.id)).toBeNull();
  });
});

describe("two people changing the same order: the second sees a clear message", () => {
  test("the second click is refused with a message and the list catches up", async () => {
    // The seed has nine pending orders; bun:sqlite types rows as unknown.
    const order = db
      .query("SELECT id FROM orders WHERE status = 'pending' ORDER BY createdAt DESC, id DESC LIMIT 1")
      .get() as { id: number };
    const staff = addUser("Order Staff", "staff");
    const first = await visit(ADMIN_EMAIL, "/admin/orders");
    const second = await visit(staff.email, "/admin/orders");
    for (const page of [first, second]) {
      await page.getByLabel("Status").selectOption("pending");
      await poll(() => page.locator("tbody tr").first().locator("td").first().textContent()).toBe(String(order.id));
    }
    const markPaid = (page: Page) =>
      page.locator("tbody tr").filter({ has: page.getByRole("cell", { name: String(order.id), exact: true }) });

    await markPaid(first).getByRole("button", { name: "Mark paid" }).click();
    await poll(() => first.getByRole("status").textContent()).toBe(`Order ${order.id} is now paid.Dismiss`);

    // The second page still offers the old step.
    await markPaid(second).getByRole("button", { name: "Mark paid" }).click();
    const alert = second.getByRole("alert");
    await poll(() => alert.textContent()).toBe(`Order ${order.id} was already changed. The list is now up to date.`);
    // Filtered to pending, the order has gone from the second list.
    expect(await markPaid(second).count()).toBe(0);
    expect(db.query("SELECT status FROM orders WHERE id = $id").get({ id: order.id })).toEqual({ status: "paid" });
    // A count is always one row with one integer.
    const logged = db
      .query("SELECT count(*) AS n FROM activity WHERE message = $message")
      .get({ message: `Marked order ${order.id} as paid` }) as { n: number };
    expect(logged.n).toBe(1);
  });
});

describe("every page works at 360 pixels wide, with a keyboard, and in dark mode", () => {
  const PAGES = ["/login", "/admin", "/admin/users", "/admin/orders", "/admin/settings"] as const;
  const PHONE = { width: 360, height: 740 };

  /** Visible, enabled controls a keyboard user must be able to reach. */
  const controls = (page: Page) =>
    page.evaluate(() => {
      const selector =
        "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex='0']";
      return [...document.querySelectorAll<HTMLElement>(selector)]
        .filter((element) => {
          if (element.closest("[inert], dialog:not([open])")) return false;
          const box = element.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== "hidden";
        })
        .map((element, index) => {
          element.dataset.reach = String(index);
          return String(index);
        });
    });

  /** Tabs through the whole page and returns which marked controls got focus. */
  async function tabThrough(page: Page, count: number): Promise<Set<string>> {
    // Tabbing starts at the top of the page. Blurring is not enough: Firefox starts after the element that had
    // focus, and from the last control Tab leaves the page for the browser itself (decision 0845).
    await page.evaluate(() => {
      const start = document.createElement("span");
      start.tabIndex = -1;
      document.body.prepend(start);
      start.focus();
      start.addEventListener(
        "blur",
        () => {
          start.remove();
        },
        { once: true },
      );
    });
    const reached = new Set<string>();
    for (let i = 0; i < count * 2 + 5; i++) {
      await page.keyboard.press("Tab");
      const mark = await page.evaluate(() =>
        document.activeElement instanceof HTMLElement ? (document.activeElement.dataset.reach ?? null) : null,
      );
      if (mark !== null) reached.add(mark);
    }
    // Where the last Tab lands differs by browser. On the skip link, which shows over the menu button while
    // focused, it would fail the axe check that follows (decision 0845), so the page is left without focus.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    return reached;
  }

  /**
   * The marked controls Tab missed. Playwright's WebKit on Windows never moves to a link by keyboard, with Tab or
   * Option+Tab, so links are left out there only; WebKit on Linux, which CI runs, reaches them (decision 0845).
   */
  async function missed(page: Page, marks: string[], reached: Set<string>): Promise<string[]> {
    const left = marks.filter((mark) => !reached.has(mark));
    if (!windowsWebKit()) return left;
    const links = await page.evaluate(
      (list) => list.filter((mark) => document.querySelector(`[data-reach="${mark}"]`)?.localName === "a"),
      left,
    );
    return left.filter((mark) => !links.includes(mark));
  }

  for (const scheme of ["light", "dark"] as const) {
    for (const path of PAGES) {
      test(`${path} in ${scheme} mode at 360 px: no axe problems, no sideways scroll, every control by keyboard`, async () => {
        const page = await visit(path === "/login" ? null : ADMIN_EMAIL, path, {
          viewport: PHONE,
          colorScheme: scheme,
        });
        expect(pathOf(page)).toBe(path);
        const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        expect(background).toBe(scheme === "dark" ? "rgb(16, 16, 16)" : "rgb(245, 245, 245)");

        expect(await axeProblems(page)).toEqual([]);
        const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(await overflow()).toBeLessThanOrEqual(0);

        const marks = await controls(page);
        expect(marks.length).toBeGreaterThan(0);
        const reached = await tabThrough(page, marks.length);
        expect(await missed(page, marks, reached)).toEqual([]);

        if (path !== "/login") {
          // The menu opens from the keyboard and its links are reachable and fit.
          const menu = page.getByRole("button", { name: "Menu" });
          await menu.focus();
          await page.keyboard.press("Enter");
          await poll(() => menu.getAttribute("aria-expanded")).toBe("true");
          const links = page.getByRole("navigation", { name: "Main" }).getByRole("link");
          expect(await links.count()).toBe(4);
          for (const link of await links.all()) expect(await link.isVisible()).toBe(true);
          expect(await overflow()).toBeLessThanOrEqual(0);
          const withMenu = await controls(page);
          const reachedWithMenu = await tabThrough(page, withMenu.length);
          expect(await missed(page, withMenu, reachedWithMenu)).toEqual([]);
          expect(await axeProblems(page)).toEqual([]);
        }
      });
    }

    test(`the users dialog and its errors in ${scheme} mode at 360 px`, async () => {
      const page = await visit(ADMIN_EMAIL, "/admin/users", { viewport: PHONE, colorScheme: scheme });
      await page.getByRole("button", { name: "Add user" }).click();
      await poll(() => page.getByRole("dialog", { name: "Add user" }).isVisible()).toBe(true);
      await page.getByRole("button", { name: "Save" }).click();
      await poll(() => page.locator("#name-error").textContent()).toBe("Enter a name.");
      expect(await axeProblems(page)).toEqual([]);
      const box = await page.locator("dialog").boundingBox();
      expect(box !== null && box.x >= 0 && box.x + box.width <= PHONE.width).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(
        0,
      );
    });

    test(`a toast and an error message in ${scheme} mode at 360 px`, async () => {
      const page = await visit(ADMIN_EMAIL, "/admin/users", { viewport: PHONE, colorScheme: scheme });
      await page.getByLabel("Search").fill("Demo Admin");
      await poll(() => rowNames(page)).toEqual(["Demo Admin"]);
      await userRow(page, "Demo Admin").getByRole("button", { name: "Delete" }).click();
      await userRow(page, "Demo Admin").getByRole("button", { name: "Confirm delete" }).click();
      await poll(() => page.getByRole("alert").count()).toBe(1);
      expect(await axeProblems(page)).toEqual([]);
    });
  }

  test("the chart's columns and table work by keyboard", async () => {
    const page = await visit(ADMIN_EMAIL, "/admin", { viewport: PHONE });
    const band = page.locator(".band").first();
    await band.focus();
    expect(await band.locator(".tip").isVisible()).toBe(true);
    await page.getByText("Show as table").focus();
    await page.keyboard.press("Enter");
    expect(await page.locator(".chart table").isVisible()).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});

describe("the overview", () => {
  test("refresh reloads the figures and the activity feed", async () => {
    const page = await visit(ADMIN_EMAIL, "/admin");
    db.query("INSERT INTO activity (actor, message) VALUES ('Tester', 'Refresh probe')").run();
    expect(await page.getByText("Refresh probe").count()).toBe(0);
    await page.getByRole("button", { name: "Refresh" }).click();
    await poll(() => page.getByText("Refresh probe").count()).toBe(1);
  });
});

beforeEach(() => {
  // Every test starts with the seeded admin as an admin, whatever an earlier failure left behind.
  db.query("UPDATE users SET role = 'admin' WHERE email = $email").run({ email: ADMIN_EMAIL });
});

describe("the Content Security Policy", () => {
  test("is enforced on every page: an inline script is refused, and the live pages above all worked", async () => {
    const page = await visit(ADMIN_EMAIL, "/admin/users");
    const response = await page.reload();
    expect(response?.headers()["content-security-policy"]).toBe(POLICY);
    expect(POLICY).not.toContain("unsafe-eval");
    const ran = await page.evaluate(() => {
      const script = document.createElement("script");
      script.textContent = "document.body.dataset.inline = 'ran'";
      document.head.append(script);
      return document.body.dataset.inline ?? "blocked";
    });
    expect(ran).toBe("blocked");
    await poll(() => violations.length).toBeGreaterThan(0);
    // The probe's own violation is expected; afterEach checks that nothing else was blocked.
    violations = [];
  });
});
