// test/pages.test.ts: the whole app in memory, the way `whippet dev` builds it, as one visitor with cookies.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { createTestApp, signIn } from "whippet-lang/test";

const root = join(import.meta.dir, "..");

test("the home page renders", async () => {
  const app = await createTestApp({ root });
  const home = await app.page("/");
  expect(home.text("h1")).toBe("Home");
  expect(home.attr("a", "href")).toBe("/account");
});

test("a signed-out visitor is sent to sign in", async () => {
  const app = await createTestApp({ root });
  const response = await app.handle(new Request("http://localhost/account"));
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("/login");
});

test("a signed-in visitor sees the account page", async () => {
  const app = await createTestApp({ root });
  await signIn(app, { userId: 42 });
  const account = await app.page("/account");
  expect(account.text()).toContain("Signed in as user 42.");
});
