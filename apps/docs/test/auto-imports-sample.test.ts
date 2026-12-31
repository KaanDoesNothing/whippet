/**
 * The auto-imports guide's sample works (decision 0447): in `src/samples/auto-imports`, `whippet check` type-checks
 * templates that use components and helpers without importing them, and `bun test` renders the page.
 */
import { expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";

setDefaultTimeout(120_000);

const cwd = join(import.meta.dir, "../src/samples/auto-imports");
const CLI = join(import.meta.dir, "../../../packages/whippet/src/cli.ts");

async function run(args: readonly string[]): Promise<{ code: number; output: string }> {
  const child = Bun.spawn([process.execPath, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { code, output: stdout + stderr };
}

test("whippet check accepts the auto-imported names", async () => {
  const result = await run([CLI, "check"]);
  expect(result.output).toContain("whippet check: no problems in 3 .whip files.");
  expect(result.code).toBe(0);
});

test("the page renders with them", async () => {
  const result = await run(["test"]);
  expect(result.output).toMatch(/\b1 pass\b/);
  expect(result.code).toBe(0);
});
