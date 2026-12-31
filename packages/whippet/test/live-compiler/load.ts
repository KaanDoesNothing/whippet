/**
 * Compiles `.whip` sources and imports the result in tests, without the Bun loader: the module is written to a
 * temporary directory with the runtime, Elysia and relative imports pointed at absolute paths.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compile } from "../../src/compiler/index";
import type { Component } from "../../src/server/runtime";

const RUNTIME = join(import.meta.dir, "../../src/server/runtime.ts").replaceAll("\\", "/");
const ELYSIA = Bun.resolveSync("elysia", import.meta.dir).replaceAll("\\", "/");
const DIR = mkdtempSync(join(tmpdir(), "whippet-live-"));
const FIXTURES = join(import.meta.dir, "fixtures");
let counter = 0;

/** The source of a fixture. */
export function fixture(name: string): string {
  return readFileSync(join(FIXTURES, name), "utf8");
}

/** Compiles `source`, failing with the diagnostics when there are any errors. */
export function compileOrThrow(source: string, name: string): string {
  // The id must not be one that test/live/fixtures.ts registers: all test files share one live registry, so a
  // clash replaced its Todos whenever Bun ran this directory's tests first (decision 0820).
  const { code, diagnostics } = compile(source, { filename: `${name}.whip`, id: `test/live-compiler/${name}` });
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length > 0) throw new Error(errors.map((d) => `${d.code} ${d.message}`).join("\n"));
  return code;
}

/** Compiles a fixture (or `source`) and imports its default export. */
export async function load(name: string, source = fixture(`${name}.whip`)): Promise<Component<never>> {
  const code = compileOrThrow(source, name)
    .replace(`from "whippet-lang/runtime"`, `from ${JSON.stringify(RUNTIME)}`)
    .replace(`from "elysia"`, `from ${JSON.stringify(ELYSIA)}`)
    .replace(/from "(\.\.?\/[^"]+)"/g, (_, path: string) => `from ${JSON.stringify(Bun.resolveSync(path, FIXTURES))}`);
  counter += 1;
  const path = join(DIR, `${name}${String(counter)}.ts`);
  writeFileSync(path, code);
  // A dynamic import is typed by what it finds at runtime; compiled modules default-export a component.
  const module = (await import(path)) as { default: Component<never> };
  return module.default;
}
