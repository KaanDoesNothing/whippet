/**
 * The testing guide's samples run (decision 0444): `src/samples/testing` is a small project whose tests the guide
 * shows file by file. They run here with `bun test` in that folder, with its own `bunfig.toml` preload, exactly as
 * a reader would run them. The browser sample (`*.e2e.ts`) is not picked up by `bun test` and runs with the e2e
 * suite instead.
 */
import { expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";

setDefaultTimeout(120_000);

test("the testing guide's samples pass", async () => {
  const run = Bun.spawn([process.execPath, "test"], {
    cwd: join(import.meta.dir, "../src/samples/testing"),
    env: { ...Bun.env, NODE_ENV: "test" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, output] = await Promise.all([run.exited, new Response(run.stderr).text()]);
  if (code !== 0) console.error(output);
  expect(code).toBe(0);
  expect(output).toMatch(/\b7 pass\b/);
  expect(output).toMatch(/\b0 fail\b/);
});
