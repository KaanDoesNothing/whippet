/**
 * The engine example (decisions 0400 to 0419), through `createApp` as `whippet dev` and `whippet start` run it:
 * a cached home page that signed-in visitors never share, a cached CORS API, a redirect, runtime config in the
 * page, and the cleanup task.
 */
import { afterAll, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { createApp, runTask } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";
import { invalidate, storage } from "whippet-lang/storage";

Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
Bun.env.WHIPPET_GREETING = "Hi";

const root = join(import.meta.dir, "..");
const app = await createApp(await loadConfig(root), { root, dev: true });
const call = (path: string, init?: RequestInit) => app.handle(new Request(`http://localhost${path}`, init));

afterAll(async () => {
  await invalidate("pages");
  rmSync(join(root, ".whippet", "cache"), { recursive: true, force: true });
});

test("the home page is cached for guests, with runtime config from the environment", async () => {
  await invalidate("pages");
  const first = await call("/");
  const second = await call("/");
  const html = await first.text();
  expect(html).toContain("Hi from the engine example");
  expect(html).toContain('{"siteName":"Engine example"}');
  expect(first.headers.get("x-whippet-cache")).toBe("MISS");
  expect(second.headers.get("x-whippet-cache")).toBe("HIT");
  expect(await second.text()).toBe(html);
});

test("a visitor with a session cookie always gets a fresh page", async () => {
  const page = await call("/", { headers: { cookie: "whippet_session=anything" } });
  expect(page.headers.get("x-whippet-cache")).toBe("BYPASS");
  expect(page.headers.get("cache-control")).toBe("private, no-store");
});

test("the quote API is cached and open to other sites", async () => {
  const first = await call("/api/quote", { headers: { origin: "https://other.example" } });
  const second = await call("/api/quote");
  expect(first.headers.get("access-control-allow-origin")).toBe("*");
  expect(await second.json()).toEqual(await first.json());
});

test("/about redirects home", async () => {
  const response = await call("/about");
  expect(response.status).toBe(301);
  expect(response.headers.get("location")).toBe("/");
});

test("the cleanup task resets the counters", async () => {
  await call("/api/visits", { method: "POST", headers: { origin: "http://localhost" } });
  expect(await storage().get("visits")).toBe(1);
  expect(await runTask("cleanup")).toEqual({ removed: ["visits", "quotes-served"] });
  expect(await storage().get("visits")).toBeNull();
});
