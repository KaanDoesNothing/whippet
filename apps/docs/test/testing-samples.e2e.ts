/**
 * The testing guide's browser sample runs (decision 0444): `src/samples/testing/test/counter.e2e.ts`, run by path in
 * its own folder as the guide tells readers to.
 *
 * Run with `bun run e2e` (Chromium once: `bunx playwright install chromium`).
 */
import { expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";

setDefaultTimeout(120_000);

test("the testing guide's browser sample passes", async () => {
  const run = Bun.spawn([process.execPath, "test", "./test/counter.e2e.ts"], {
    cwd: join(import.meta.dir, "../src/samples/testing"),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, output] = await Promise.all([run.exited, new Response(run.stderr).text()]);
  if (code !== 0) console.error(output);
  expect(code).toBe(0);
  expect(output).toMatch(/\b1 pass\b/);
});
