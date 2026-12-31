/**
 * Maintenance mode (decisions 0585 and 0586): the stored state, the gate, and the plugin answering 503 while
 * health checks, static files and visitors with the bypass cookie get through.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Elysia } from "elysia";
import { whippet } from "../../src/elysia";
import type { Context } from "../../src/index";
import { maintenanceGate, maintenancePage } from "../../src/maintenance/gate";
import {
  goDown,
  goUp,
  hashSecret,
  MAINTENANCE_COOKIE,
  maintenanceStorage,
  readMaintenance,
} from "../../src/maintenance/state";
import { memoryDriver } from "../../src/storage/memory";
import { createStorage } from "../../src/storage/storage";
import { fsDriver } from "../../src/storage/fs";

const SECRET = "test-secret-".padEnd(64, "0");
// Inside the repository: the .whip loader compiles only files under the project root.
const scratch = mkdtempSync(join(import.meta.dir, ".tmp-"));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

const memoryStore = () => createStorage({ "": memoryDriver() }).at("maintenance");
const none = () => Promise.resolve(null);

describe("state", () => {
  test("goDown stores a hashed secret, readMaintenance reads it, goUp removes it", async () => {
    const store = memoryStore();
    expect(await readMaintenance(store)).toBeNull();
    const state = await goDown(store, { secret: "let-me-in", retry: 60, message: "Back soon", now: new Date(0) });
    expect(state).toEqual({
      since: "1970-01-01T00:00:00.000Z",
      retry: 60,
      secret: hashSecret("let-me-in"),
      message: "Back soon",
    });
    expect(await readMaintenance(store)).toEqual(state);
    expect(await goUp(store)).toBe(true);
    expect(await goUp(store)).toBe(false);
    await store.set("state", "garbage");
    expect(await readMaintenance(store)).toBeNull();
    expect((await goDown(store, {})).secret).toBeNull();
  });

  test("maintenanceStorage uses the app's storage unless it is memory", async () => {
    const root = join(scratch, "storage");
    const shared = createStorage({ "": memoryDriver(), maintenance: fsDriver({ base: join(root, "shared") }) });
    await goDown(maintenanceStorage(shared, root), {});
    expect(await readMaintenance(shared.at("maintenance"))).not.toBeNull();
    const memory = createStorage({ "": memoryDriver() });
    await goDown(maintenanceStorage(memory, root), {});
    // Memory is not shared between processes, so the state went to .whippet/maintenance.json.
    expect(await memory.get("maintenance:state")).toBeNull();
    expect(await readMaintenance(maintenanceStorage(createStorage({ "": memoryDriver() }), root))).not.toBeNull();
  });
});

describe("maintenanceGate", () => {
  test("lets everything through while up, and re-reads the state after `refresh`", async () => {
    const store = memoryStore();
    let now = 0;
    const gate = maintenanceGate({ store, production: false, refresh: 1000, now: () => now });
    expect(await gate(new Request("http://x/"), none)).toBeNull();
    await goDown(store, { retry: 30 });
    now = 500;
    expect(await gate(new Request("http://x/"), none)).toBeNull();
    now = 1500;
    const response = await gate(new Request("http://x/"), none);
    expect(response?.status).toBe(503);
    expect(response?.headers.get("retry-after")).toBe("30");
    expect(response?.headers.get("cache-control")).toBe("no-store");
    expect(await response?.text()).toContain("Down for maintenance");
  });

  test("answers JSON for /api and JSON clients, the custom page for HTML, nothing for HEAD", async () => {
    const store = memoryStore();
    await goDown(store, { message: "<b>Back at two</b>" });
    const gate = maintenanceGate({ store, production: false });
    const api = await gate(new Request("http://x/api/users"), none);
    expect(api?.headers.get("retry-after")).toBeNull();
    expect(await api?.json()).toEqual({ status: 503, error: "The app is down for maintenance." });
    const json = await gate(new Request("http://x/data", { headers: { accept: "application/json" } }), none);
    expect(json?.headers.get("content-type")).toContain("application/json");
    const custom = await gate(new Request("http://x/"), () => Promise.resolve("<h1>Custom</h1>"));
    expect(await custom?.text()).toBe("<h1>Custom</h1>");
    const failing = await gate(new Request("http://x/"), () => Promise.reject(new Error("broken page")));
    expect(await failing?.text()).toContain("&lt;b&gt;Back at two&lt;/b&gt;");
    const head = await gate(new Request("http://x/", { method: "HEAD" }), none);
    expect(head?.status).toBe(503);
    expect(await head?.text()).toBe("");
  });

  test("the secret path sets the bypass cookie, which then lets requests through", async () => {
    const store = memoryStore();
    await goDown(store, { secret: "let me in" });
    const gate = maintenanceGate({ store, production: true });
    const wrong = await gate(new Request("http://x/guess"), none);
    expect(wrong?.status).toBe(503);
    expect((await gate(new Request("http://x/%E0%A4%A"), none))?.status).toBe(503);
    expect((await gate(new Request("http://x/let%20me%20in/more"), none))?.status).toBe(503);
    const bypass = await gate(new Request("http://x/let%20me%20in"), none);
    expect(bypass?.status).toBe(303);
    expect(bypass?.headers.get("location")).toBe("/");
    const cookie = bypass?.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${MAINTENANCE_COOKIE}=${hashSecret("let me in")}`);
    expect(cookie).toContain("HttpOnly; SameSite=Lax; Secure");
    expect(cookie).not.toContain("let me in");
    const pair = cookie.split(";")[0] ?? "";
    expect(await gate(new Request("http://x/", { headers: { cookie: `a=1; ${pair}` } }), none)).toBeNull();
    expect(
      (await gate(new Request("http://x/", { headers: { cookie: `${MAINTENANCE_COOKIE}=nope` } }), none))?.status,
    ).toBe(503);
  });

  test("a storage error keeps the last known state", async () => {
    let fail = false;
    const store = memoryStore();
    const flaky = { ...store, get: <T>(key: string) => (fail ? Promise.reject(new Error("down")) : store.get<T>(key)) };
    let now = 0;
    const gate = maintenanceGate({ store: flaky, production: false, refresh: 10, now: () => now });
    await goDown(store, {});
    expect((await gate(new Request("http://x/"), none))?.status).toBe(503);
    fail = true;
    now = 100;
    expect((await gate(new Request("http://x/"), none))?.status).toBe(503);
  });

  test("maintenancePage has a default line", () => {
    expect(maintenancePage(null)).toContain("will be back shortly");
  });
});

describe("the plugin while down", () => {
  const root = join(scratch, "app");
  mkdirSync(join(root, "pages"), { recursive: true });
  mkdirSync(join(root, "public"), { recursive: true });
  writeFileSync(join(root, "pages", "index.whip"), "p Home\n");
  writeFileSync(join(root, "public", "robots.txt"), "User-agent: *\n");
  const emptyContext = (): Context => Object.create(null) as Context;
  const app = () =>
    new Elysia().use(
      whippet({
        secret: SECRET,
        context: emptyContext,
        root,
        pages: "pages",
        public: "public",
        health: true,
        production: false,
      }),
    );

  test("pages answer 503 while health and static files keep working; 503.whip is used and is not a route", async () => {
    const store = maintenanceStorage(createStorage({ "": memoryDriver() }), root);
    await goDown(store, { retry: 120, secret: "open-sesame" });
    try {
      const plain = app();
      const page = await plain.handle(new Request("http://localhost/"));
      expect(page.status).toBe(503);
      expect(page.headers.get("retry-after")).toBe("120");
      expect(await page.text()).toContain("Down for maintenance");
      expect((await plain.handle(new Request("http://localhost/_whippet/health"))).status).toBe(200);
      expect((await plain.handle(new Request("http://localhost/robots.txt"))).status).toBe(200);
      const bypass = await plain.handle(new Request("http://localhost/open-sesame"));
      const cookie = (bypass.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
      const home = await plain.handle(new Request("http://localhost/", { headers: { cookie } }));
      expect(home.status).toBe(200);
      expect(await home.text()).toContain("Home");

      writeFileSync(join(root, "pages", "503.whip"), "h1 We are upgrading\n");
      const custom = app();
      const answer = await custom.handle(new Request("http://localhost/"));
      expect(answer.status).toBe(503);
      expect(await answer.text()).toContain("We are upgrading");
      await goUp(store);
      // Up again (a new app reads the state at once): 503.whip is not a page of its own.
      const up = app();
      expect((await up.handle(new Request("http://localhost/"))).status).toBe(200);
      expect((await up.handle(new Request("http://localhost/503"))).status).toBe(404);
    } finally {
      await goUp(store);
    }
  });
});
