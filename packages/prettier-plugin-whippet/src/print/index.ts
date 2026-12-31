/**
 * The Whippet printer: a parsed file in, canonical text out. Pure; embedded code formatted by Prettier is
 * passed in, and anything without a formatted version is printed as written.
 */
import type { Doc } from "prettier";
import type { ast } from "whippet-lang/compiler";
import { findComments } from "../comments";
import type { Source } from "../source";
import type { Entry, FormattedCode, HandlerStatements } from "./context";
import { layout } from "./layout";
import { printMarkup } from "./markup";
import { printSections } from "./sections";

export type { FormattedCode, HandlerStatements } from "./context";

/** Options for {@link printFile}. */
export interface PrintOptions {
  /** Lines longer than this break their attribute or parameter lists. */
  readonly printWidth: number;
  /** Embedded code already formatted by Prettier; missing entries are printed as written. */
  readonly formatted?: FormattedCode;
  /** `on:` handlers as Prettier documents, for those written over several lines; missing ones print as written. */
  readonly statements?: HandlerStatements;
}

/**
 * Prints a parsed `.whip` file in canonical form.
 *
 * @example
 * ```ts
 * const text = "p(  class=\"x\" ) Hi\n";
 * printFile(parse(text, "A.whip").file, indexLines(text), { printWidth: 80 }); // 'p(class="x") Hi\n'
 * ```
 */
export function printFile(file: ast.File, source: Source, options: PrintOptions): string {
  const ctx = {
    source,
    formatted: options.formatted ?? new Map<ast.Code, string>(),
    statements: options.statements ?? new Map<ast.Code, Doc>(),
    printWidth: options.printWidth,
  };
  const entries: Entry[] = [];
  printSections(ctx, file, entries);
  printMarkup(ctx, file.body, 0, entries);
  return layout(ctx, entries, findComments(source, file));
}
