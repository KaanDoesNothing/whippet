/**
 * Shared test helpers: formatting through Prettier with the plugin, and checks that formatting kept the meaning.
 */
import { expect } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import * as prettier from "prettier";
import { compile, parse, type Diagnostic } from "whippet-lang/compiler";
import * as whippet from "../src/index";

export const ROOT = join(import.meta.dir, "..", "..", "..");

/** Formats `.whip` text with the plugin, as `whippet fmt` does. */
export function format(text: string, options: prettier.Options = {}): Promise<string> {
  return prettier.format(text, { parser: "whippet", plugins: [whippet], printWidth: 120, ...options });
}

/** Every `.whip` file in the repository, as `[relative path, text]`. */
export function repositoryFiles(): [string, string][] {
  const files: [string, string][] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "dist") continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".whip")) {
        files.push([relative(ROOT, path).replaceAll("\\", "/"), readFileSync(path, "utf8")]);
      }
    }
  };
  for (const top of ["packages", "examples", "apps", "bench"]) walk(join(ROOT, top));
  return files.sort(([a], [b]) => a.localeCompare(b));
}

/** True when the text parses without errors. */
export function parses(text: string): boolean {
  return parse(text, "test.whip").diagnostics.every((d) => d.severity !== "error");
}

/**
 * Embedded code without the differences formatting may make: spaces, quotes, semicolons, commas, parentheses, and
 * where comments sit. Prettier attaches a comment to a neighbouring node, so `pa\n// note\n= page + 1` becomes
 * `pa =\n// note\npage + 1`: the same code. The text of a comment cannot change meaning; whether the code does is
 * also checked by comparing the compiled modules in {@link expectSameMeaning}.
 */
function canonicalCode(code: string): string {
  // Strings are matched first and kept, so a `//` in `"https://…"` or in a template literal's text is not read as
  // a comment (decision 0790).
  return code
    .replace(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\[\s\S])*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "$1")
    .replace(/[\s;,()]/g, "")
    .replaceAll("'", '"');
}

/** The syntax tree without positions, with embedded code canonicalized. */
export function shape(text: string): string {
  const { file } = parse(text, "test.whip");
  return JSON.stringify(file, (key, value: unknown) => {
    if (key === "span" || key === "nameSpan" || key === "lineStarts") return undefined;
    if (typeof value === "object" && value !== null && "kind" in value && value.kind === "Code" && "code" in value) {
      return typeof value.code === "string" ? canonicalCode(value.code) : value.code;
    }
    return value;
  });
}

function describe(d: Diagnostic): string {
  return `${d.code} ${d.message}`;
}

/**
 * Asserts that `formatted` means the same as `written`: the same tree, the same diagnostics, and (when the file
 * compiles) the same generated module once both are put through Prettier.
 */
export async function expectSameMeaning(written: string, formatted: string, filename = "Test.whip"): Promise<void> {
  // Prettier reads `\r\n` and a lone `\r` as line breaks and writes `\n` (or what `endOfLine` says), before any
  // plugin sees the text. `whippet fmt` refuses a lone `\r`, which Whippet itself does not treat as a line break.
  const original = written.replace(/\r\n?/g, "\n");
  expect(shape(formatted)).toBe(shape(original));
  const options = { filename, id: filename.replace(/\.whip$/, "") };
  const before = compile(original, options);
  const after = compile(formatted, options);
  expect(after.diagnostics.map(describe)).toEqual(before.diagnostics.map(describe));
  if (before.code === "") return;
  const normalize = async (code: string, printWidth: number): Promise<string> => {
    try {
      // `collapse`: live action bodies are copied as written, and an object the formatter wrapped would otherwise
      // stay expanded only because of where its first line breaks (decision 0171).
      return await prettier.format(code, { parser: "typescript", objectWrap: "collapse", printWidth });
    } catch {
      // Code generation can emit invalid TypeScript for odd input (a line comment ending a prop type); then
      // compare the modules without whitespace or a trailing comma, which the formatter adds when it breaks an
      // import over lines (decision 0790). A comma after a comma is kept: `[a,,]` has a hole.
      return code.replace(/\s/g, "").replace(/(?<=[^,]),(?=[}\])])/g, "");
    }
  };
  const [formattedCode, writtenCode] = [await normalize(after.code, 80), await normalize(before.code, 80)];
  if (formattedCode === writtenCode) return;
  // Prettier breaks a `${…}` interpolation only when it was written over several lines, so a long expression the
  // formatter joined compiles to a module Prettier lays out differently: the same code. Without a width limit
  // Prettier breaks only where the code forces it (decision 0790). The diff is shown at the readable width.
  const unlimited = Number.MAX_SAFE_INTEGER;
  if ((await normalize(after.code, unlimited)) === (await normalize(before.code, unlimited))) return;
  expect(formattedCode).toBe(writtenCode);
}
