// The whole app in memory, the way `whippet dev` builds it (whippet-lang/test). Run with `bun test`.
import "./setup";
import { expect, test } from "bun:test";
import { join } from "node:path";
import { createTestApp } from "whippet-lang/test";

const root = join(import.meta.dir, "..");

test("the home page renders", async () => {
  const app = await createTestApp({ root });
  const home = await app.page("/");
  expect(home.text("h1")).toStartWith("Welcome to ");
  expect(home.has('a[href="/signup"]')).toBe(true);
});

test("a signed-out visitor is sent to sign in", async () => {
  const app = await createTestApp({ root });
  const response = await app.handle(new Request("http://localhost/notes"));
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("/login");
});
