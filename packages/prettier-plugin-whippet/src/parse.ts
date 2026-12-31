/**
 * The plugin's parser: Whippet's own, from `whippet-lang/compiler`. A file with errors is refused with its
 * diagnostics instead of being printed, because a recovered tree may have dropped parts of the source.
 */
import { parse, type Diagnostic, type ast } from "whippet-lang/compiler";
import { indexLines, type Source } from "./source";

/**
 * The node Prettier sees: the whole file. Prettier never walks into it (see `getVisitorKeys`).
 *
 * @example
 * ```ts
 * const root: WhippetRoot = await parsers.whippet.parse(text, options);
 * root.file.body.length; // top-level nodes of the .whip file
 * ```
 */
export interface WhippetRoot {
  readonly type: "WhippetRoot";
  readonly file: ast.File;
  readonly source: Source;
}

/**
 * A `.whip` file that does not parse. `loc` lets Prettier print a code frame for the first problem.
 *
 * @example
 * ```ts
 * try {
 *   await prettier.format("p(title=x)", { parser: "whippet", plugins: [whippet] });
 * } catch (error) {
 *   if (error instanceof WhippetSyntaxError) error.diagnostics[0]?.code; // "WHIP2004"
 * }
 * ```
 */
export class WhippetSyntaxError extends SyntaxError {
  readonly diagnostics: readonly Diagnostic[];
  readonly loc: { readonly start: { readonly line: number; readonly column: number } };

  constructor(diagnostics: readonly Diagnostic[], filename: string) {
    const lines = diagnostics.map((d) => {
      const { line, column } = d.span.start;
      const help = d.suggestion === undefined ? "" : ` ${d.suggestion}`;
      return `${filename}:${String(line)}:${String(column)} ${d.code}: ${d.message}${help}`;
    });
    super(`Not formatted, because the file has errors:\n${lines.join("\n")}`);
    this.name = "WhippetSyntaxError";
    this.diagnostics = diagnostics;
    const first = diagnostics[0]?.span.start;
    this.loc = { start: { line: first?.line ?? 1, column: first?.column ?? 1 } };
  }
}

/**
 * Parses a `.whip` file for printing, throwing {@link WhippetSyntaxError} when it has errors.
 *
 * @example
 * ```ts
 * parseWhippet("p Hi", "A.whip").file.body.length; // 1
 * ```
 */
export function parseWhippet(text: string, filename = "input.whip"): WhippetRoot {
  const { file, diagnostics } = parse(text, filename);
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  if (errors.length > 0) throw new WhippetSyntaxError(errors, filename);
  return { type: "WhippetRoot", file, source: indexLines(text) };
}
