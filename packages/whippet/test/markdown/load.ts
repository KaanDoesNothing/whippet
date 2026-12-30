/**
 * Compiles a `.md` source and imports the module, without a `.md` loader: the module is written to a temporary
 * directory with `whippet-lang/runtime` pointed at the source. `.whip` files next to it are compiled with
 * `compile` and written as `.whip.ts`, because the `.whip` loader only accepts files inside the project.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "bun:test";
import { compile } from "../../src/compiler";
import { compileMarkdown, type MarkdownOptions, type MarkdownResult } from "../../src/compiler/markdown";
import type { Component } from "../../src/server/runtime";

const RUNTIME = join(import.meta.dir, "../../src/server/runtime.ts").replaceAll("\\", "/");
// The prefix matches the coverage ignore pattern in bunfig.toml.
const DIR = mkdtempSync(join(tmpdir(), "whippet-codegen-md-"));
let counter = 0;

export interface MarkdownModule {
  readonly default: Component<Record<string, never>>;
  readonly frontmatter: Record<string, unknown>;
  readonly headings: readonly { depth: number; text: string; id: string }[];
}

/** Points the runtime at the source and `.whip` imports at the compiled `.whip.ts` files next to them. */
const rewrite = (code: string): string =>
  code
    .replace(`from "whippet-lang/runtime"`, `from ${JSON.stringify(RUNTIME)}`)
    .replace(/(from\s+"[^"]+\.whip)"/g, '$1.ts"');

export const compileMd = (source: string, options: Partial<MarkdownOptions> = {}): MarkdownResult =>
  compileMarkdown(source, { filename: "page.md", id: "content/page", ...options });

/** Compiles, expects no errors, imports the module and renders it. */
export async function renderMd(
  source: string,
  options: Partial<MarkdownOptions> = {},
  files: Readonly<Record<string, string>> = {},
): Promise<{ html: string; module: MarkdownModule; result: MarkdownResult }> {
  const result = compileMd(source, options);
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  const dir = join(DIR, String((counter += 1)));
  mkdirSync(dir, { recursive: true });
  for (const [name, contents] of Object.entries(files)) {
    if (!name.endsWith(".whip")) {
      writeFileSync(join(dir, name), rewrite(contents));
      continue;
    }
    const compiled = compile(contents, { filename: name, id: `test/${name}` });
    expect(compiled.diagnostics).toEqual([]);
    writeFileSync(join(dir, `${name}.ts`), rewrite(compiled.code));
  }
  writeFileSync(join(dir, "page.md.ts"), rewrite(result.code));
  // The test owns the module it just wrote, so its shape is the generated one.
  const module = (await import(join(dir, "page.md.ts"))) as MarkdownModule;
  return { html: await module.default.render({}), module, result };
}

/** Diagnostics as `CODE line:column`, for compact position assertions. */
export const where = (result: MarkdownResult): string[] =>
  result.diagnostics.map((d) => `${d.code} ${String(d.span.start.line)}:${String(d.span.start.column)}`);
