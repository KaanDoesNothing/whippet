/**
 * Builds are deterministic (decision 0467): two separate processes, each from its own copy of the fixture at
 * another path, write the same generated files (Open Graph image, font stylesheet, color mode script) under the
 * same hashed names, with the same bytes, and link them from the same HTML.
 */
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, relative } from "node:path";

setDefaultTimeout(60_000);

const here = import.meta.dir;
const repo = join(here, "../../../..");
const font = join(repo, "examples/site/app/og/inter-bold.ttf");
const work = join(here, ".deterministic");

afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

/** Every file under `dir`, by relative path, with its bytes. */
function files(dir: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    found.set(relative(dir, path).replaceAll("\\", "/"), readFileSync(path).toString("base64"));
  }
  return found;
}

async function build(name: string): Promise<Map<string, string>> {
  const root = join(work, name, "project");
  const out = join(work, name, "out");
  cpSync(join(here, "fixture"), root, { recursive: true });
  const child = Bun.spawn([process.execPath, join(here, "build-once.ts"), root, out, font], {
    cwd: repo,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, error] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  expect(error).toBe("");
  expect(code).toBe(0);
  return files(out);
}

test("two builds from two folders write the same files with the same bytes", async () => {
  const first = await build("a");
  const second = await build("b");
  const names = [...first.keys()].sort();
  expect(names.some((name) => /^_whippet\/og\/[a-f0-9]{16}\.png$/.test(name))).toBe(true);
  expect(names.some((name) => /^_whippet\/fonts\/[a-f0-9]{16}\.css$/.test(name))).toBe(true);
  expect(names.some((name) => /^_whippet\/color-mode\.[a-f0-9]{16}\.js$/.test(name))).toBe(true);
  expect([...second.keys()].sort()).toEqual(names);
  for (const name of names) expect(second.get(name)).toBe(first.get(name));
});
