// test/welcome.test.ts
import { expect, test } from "bun:test";
import { createTestApp, runJobs } from "whippet-lang/test";

test("signing up queues the welcome email", async () => {
  const app = await createTestApp({ root: import.meta.dir });
  await app.fetch("/api/welcome", { method: "POST" });
  // The job queued with a delay of a day is not due yet.
  expect(await runJobs()).toEqual({ done: 1, retried: 0, failed: 0 });
});
