// test/index.test.ts: the page renders with the auto-imported components and helpers.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { createTestApp } from "whippet-lang/test";

test("auto-imported names work like imported ones", async () => {
  const app = await createTestApp({ root: join(import.meta.dir, "..") });
  const page = await app.page("/");
  expect(page.text("section.card h2")).toBe("Summary");
  expect(page.text()).toContain("Total: $12.50");
  expect(page.text()).toContain("Placed on 2026-12-24");
  expect(page.attr("input", "name")).toBe("coupon");
});
