/**
 * Adds the imports a template needs from the auto-import table (decision 0446), outside the pure compiler. The
 * loader prepends `@import` lines to the source it compiles and then moves every diagnostic and dev source
 * comment back by those lines, so positions match the file on disk exactly. `whippet check` and the language
 * server append plain `import` statements to the end of the shadow instead, where no mapped offset moves.
 */
import { dirname, relative, sep } from "node:path";
import type { Diagnostic, Position } from "../compiler/diagnostics";
import { usedFreeNames } from "./free";
import type { AutoImport, AutoImportTable } from "./registry";

/**
 * A source with its auto-imports prepended.
 *
 * @example
 * ```ts
 * const injection: Injection = { source: '@import Card from "./Card.whip"\np Hi', length: 32, lines: 1, names: ["Card"] };
 * ```
 */
export interface Injection {
  /** The source to compile: the import lines, then the file as written. */
  readonly source: string;
  /** Characters added before the file's first character. */
  readonly length: number;
  /** Lines added before the file's first line. */
  readonly lines: number;
  /** The names imported, sorted. */
  readonly names: readonly string[];
}

/**
 * The import specifier of `target` as seen from the file at `file`: a relative path with forward slashes, or the
 * package name as given.
 *
 * @example
 * ```ts
 * specifierFor("/site/app/pages/index.whip", "/site/app/components/Card.whip"); // "../components/Card.whip"
 * specifierFor("/site/app/pages/index.whip", "whippet-lang/i18n"); // "whippet-lang/i18n"
 * ```
 */
export function specifierFor(file: string, target: string): string {
  if (!/^(?:[A-Za-z]:[\\/]|[\\/])/.test(target)) return target;
  const path = relative(dirname(file), target).split(sep).join("/");
  return path.startsWith(".") ? path : `./${path}`;
}

/**
 * The import statements for `names`, one per module: `import Card from "..."` for components and
 * `import { a, b } from "..."` for helpers. `prefix` is `"@import "` for templates and `"import "` for shadows.
 *
 * @example
 * ```ts
 * importStatements("/site/app/pages/index.whip", ["Card"], table, "@import ");
 * // ['@import Card from "../components/Card.whip"']
 * ```
 */
export function importStatements(
  file: string,
  names: readonly string[],
  table: AutoImportTable,
  prefix: "@import " | "import ",
): string[] {
  const helpers = new Map<string, string[]>();
  const lines: string[] = [];
  for (const name of names) {
    const entry: AutoImport | undefined = table.get(name);
    if (entry === undefined) continue;
    if (entry.kind === "component") {
      lines.push(`${prefix}${name} from ${JSON.stringify(specifierFor(file, entry.from))}`);
    } else helpers.set(entry.from, [...(helpers.get(entry.from) ?? []), name]);
  }
  for (const [from, list] of helpers) {
    lines.push(`${prefix}{ ${list.join(", ")} } from ${JSON.stringify(specifierFor(file, from))}`);
  }
  return lines;
}

/**
 * The names of the table a template uses without importing them, leaving out the template itself (a component
 * that mentions its own name never imports itself).
 *
 * @example
 * ```ts
 * namesToImport(source, "/site/app/pages/index.whip", "app/pages/index.whip", table); // ["Card"]
 * ```
 */
export function namesToImport(source: string, file: string, filename: string, table: AutoImportTable): string[] {
  const candidates = new Set([...table.values()].filter((entry) => entry.from !== file).map((entry) => entry.name));
  return usedFreeNames(source, filename, candidates);
}

/**
 * Prepends the `@import` lines a template needs, or returns `null` when it needs none.
 *
 * @example
 * ```ts
 * const injection = injectAutoImports(source, "/site/app/pages/index.whip", "app/pages/index.whip", table);
 * compile(injection?.source ?? source, options);
 * ```
 */
export function injectAutoImports(
  source: string,
  file: string,
  filename: string,
  table: AutoImportTable,
): Injection | null {
  const names = namesToImport(source, file, filename, table);
  if (names.length === 0) return null;
  const lines = importStatements(file, names, table, "@import ");
  const prefix = lines.map((line) => `${line}\n`).join("");
  return { source: prefix + source, length: prefix.length, lines: lines.length, names };
}

function restorePosition(position: Position, injection: Injection): Position {
  // Only an import line itself could have a problem before the file starts; it is reported at the file's start.
  if (position.offset < injection.length) return { offset: 0, line: 1, column: 1 };
  return { ...position, offset: position.offset - injection.length, line: position.line - injection.lines };
}

/**
 * Moves a diagnostic of the injected source back to the file as written.
 *
 * @example
 * ```ts
 * const diagnostics = result.diagnostics.map((d) => restoreDiagnostic(d, injection));
 * ```
 */
export function restoreDiagnostic(diagnostic: Diagnostic, injection: Injection): Diagnostic {
  return {
    ...diagnostic,
    span: {
      start: restorePosition(diagnostic.span.start, injection),
      end: restorePosition(diagnostic.span.end, injection),
    },
  };
}

/**
 * Moves the `// <file>:<line>:<column>` comments of development output back to the file as written.
 *
 * @example
 * ```ts
 * restoreDevComments(code, "app/pages/index.whip", 1);
 * ```
 */
export function restoreDevComments(code: string, filename: string, lines: number): string {
  if (lines === 0) return code;
  const escaped = filename.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return code.replace(
    new RegExp(`^(\\s*// ${escaped}:)(\\d+)(:\\d+)$`, "gm"),
    (_match, head: string, line: string, tail: string) => `${head}${String(Math.max(1, Number(line) - lines))}${tail}`,
  );
}

/**
 * The `import` statements to append to a template's shadow, so `whippet check` and the language server type the
 * auto-imported names; `""` when there are none. Appended at the end, so no mapping of the shadow moves.
 *
 * @example
 * ```ts
 * const code = shadowCode + shadowImports(source, file, filename, table);
 * ```
 */
export function shadowImports(source: string, file: string, filename: string, table: AutoImportTable): string {
  const names = namesToImport(source, file, filename, table);
  if (names.length === 0) return "";
  return `\n// Auto-imports (whippet.config.ts autoImports).\n${importStatements(file, names, table, "import ")
    .map((line) => `${line};`)
    .join("\n")}\n`;
}
