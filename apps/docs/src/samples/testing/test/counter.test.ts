// test/counter.test.ts: actions of a live component, through the real endpoint with a real snapshot.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { callAction, createTestApp } from "whippet-lang/test";

const root = join(import.meta.dir, "..");

test("counts for a signed-in visitor", async () => {
  const app = await createTestApp({ root });
  const first = await callAction(app, "/account", "add", [1], { as: { userId: 1 } });
  expect(first.state.count).toBe(1);
  expect(first.view?.text("p")).toBe("Count: 1");
  // Continue from the answer, as the browser does with the new snapshot.
  const second = await callAction(app, first, "add", [5]);
  expect(second.state.count).toBe(6);
});

test("refuses arguments outside the schema", async () => {
  const app = await createTestApp({ root });
  const result = await callAction(app, "/account", "add", [100], { as: { userId: 1 } });
  expect(result.status).toBe(422);
  expect(result.state.count).toBe(0);
});
