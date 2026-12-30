/**
 * Loads generated modules in tests without the Bun loader: each module is written to a temporary directory
 * with `whippet-lang/runtime` pointed at the source and `.whip` imports pointed at sibling modules.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generate } from "../../src/compiler/codegen";
import type { File } from "../../src/compiler/ast";
import type { Component } from "../../src/server/runtime";

const RUNTIME = join(import.meta.dir, "../../src/server/runtime.ts").replaceAll("\\", "/");
const DIR = mkdtempSync(join(tmpdir(), "whippet-codegen-"));
let counter = 0;

/** Writes `code` as `<name>.whip.ts` in a fresh directory, or in `dir` when given. */
export function writeModule(code: string, name: string, dir?: string): string {
  const target = dir ?? join(DIR, String((counter += 1)));
  mkdirSync(target, { recursive: true });
  const rewritten = code
    .replace(`from "whippet-lang/runtime"`, `from ${JSON.stringify(RUNTIME)}`)
    .replace(/(from\s+"[^"]+\.whip)"/g, '$1.ts"');
  const path = join(target, `${name}.whip.ts`);
  writeFileSync(path, rewritten);
  return target;
}

/** Imports a compiled module's default export. */
export async function importComponent(dir: string, name: string): Promise<Component<Record<string, unknown>>> {
  const module = (await import(join(dir, `${name}.whip.ts`))) as {
    default: Component<Record<string, unknown>>;
  };
  return module.default;
}

/** Generates, loads and renders a hand-built file. */
export async function renderFile(ast: File, props: Record<string, unknown> = {}, name = "Test"): Promise<string> {
  const code = generate(ast, { name, id: `test/${name}`, filename: `${name}.whip`, dev: false });
  const dir = writeModule(code, name);
  const component = await importComponent(dir, name);
  return component.render(props);
}
