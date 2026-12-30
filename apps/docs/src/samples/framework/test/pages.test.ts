// test/pages.test.ts: the whole app in memory, the way `whippet dev` builds it, answering real requests.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";

Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";
const root = join(import.meta.dir, "..");
const app = await createApp(await loadConfig(root), { root, dev: true });

test("the sign-in page renders", async () => {
  const response = await app.handle(new Request("http://localhost/login"));
  expect(response.status).toBe(200);
  expect(await response.text()).toContain("<h1>Sign in</h1>");
});

test("a signed-out visitor is sent to sign in", async () => {
  const response = await app.handle(new Request("http://localhost/admin"));
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("/login");
});
