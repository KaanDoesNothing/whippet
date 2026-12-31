/** __title__: the app answers its home page. Run with `bun test`. */
import { expect, test } from "bun:test";
import { join } from "node:path";
import { createTestApp } from "whippet-lang/test";

test("__title__", async () => {
  const app = await createTestApp({ root: join(import.meta.dir, "..") });
  const response = await app.fetch("/");
  expect(response.status).toBeLessThan(500);
});
