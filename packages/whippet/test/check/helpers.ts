/**
 * Builds throwaway projects on disk for `whippet check` tests. Projects live in the system temp folder;
 * `whippet-lang` and `elysia` imports of shadows resolve from this package.
 */
import { expect } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { check } from "../../src/check/index";

const BASE = mkdtempSync(join(tmpdir(), "whippet-check-"));
let counter = 0;

/** Path of this package's public entry, for `paths` in fixture configs. */
export const PACKAGE_ENTRY = join(import.meta.dir, "../../src/index.ts").replaceAll("\\", "/");

/**
 * Default test timeout for files that run `whippet check`, passed to `setDefaultTimeout` (which applies per file).
 * Every check builds a TypeScript program from files just written to the temp folder: 2.4 to 3.5 s each on Windows
 * (decision 0767), so a test with two or three checks passes Bun's 5 s default there.
 */
export const TYPE_CHECK_TIMEOUT = 30_000;

/** Compiler options shared by fixture projects: strict, and no ambient `@types` so programs stay small. */
export const OPTIONS = {
  strict: true,
  target: "ES2024",
  module: "Preserve",
  moduleResolution: "bundler",
  noEmit: true,
  skipLibCheck: true,
  types: [],
  lib: ["ES2024", "DOM"],
} as const;

/** Writes `files` into a fresh folder with a `tsconfig.json` (unless one is given) and returns the folder. */
export function project(files: Readonly<Record<string, string>>, options: object = OPTIONS): string {
  counter += 1;
  const dir = join(BASE, String(counter));
  const all = { "tsconfig.json": JSON.stringify({ compilerOptions: options }), ...files };
  for (const [name, content] of Object.entries(all)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return dir;
}

/** Every problem `whippet check` finds in a project, as `file CODE line:column message`. */
export function problems(dir: string, paths: readonly string[] = []): string[] {
  const result = check({ cwd: dir, paths });
  expect(result.global).toEqual([]);
  return result.files.flatMap((file) =>
    file.diagnostics.map((d) => {
      const name = file.path.slice(dir.replaceAll("\\", "/").length + 1);
      return `${name} ${d.code} ${String(d.span.start.line)}:${String(d.span.start.column)} ${d.message}`;
    }),
  );
}

/** Problems of a single component `Test.whip` with optional extra files, without "not built yet" (WHIP9001). */
export function typeProblems(source: string, files: Readonly<Record<string, string>> = {}): string[] {
  return problems(project({ "Test.whip": source, ...files }))
    .map((line) => line.replace(/^Test\.whip /, ""))
    .filter((line) => !line.startsWith("WHIP9001"));
}
