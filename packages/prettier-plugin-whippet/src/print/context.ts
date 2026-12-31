/**
 * What every part of the printer shares: the source, the embedded code Prettier already formatted, and the
 * `Entry` type the printer produces before comments and blank lines are merged in.
 */
import type { Doc } from "prettier";
import { util } from "prettier";
import type { ast } from "whippet-lang/compiler";
import { verbatim, type Source } from "../source";

/** Formatted embedded code, keyed by the `Code` node it replaces. Multi-line text carries its own indentation. */
export type FormattedCode = ReadonlyMap<ast.Code, string>;

/**
 * `on:` handlers as Prettier documents of their statements. A handler written over several lines is laid out
 * from its document once the printer knows how deep the attribute sits (decision 0590).
 *
 * @example
 * ```ts
 * const statements: HandlerStatements = new Map([[handlerCode, await textToDoc(handlerCode.code, options)]]);
 * ```
 */
export type HandlerStatements = ReadonlyMap<ast.Code, Doc>;

/** Shared state of one print run. */
export interface PrintContext {
  readonly source: Source;
  readonly formatted: FormattedCode;
  readonly statements: HandlerStatements;
  readonly printWidth: number;
}

/**
 * One printed construct: a line that starts a node, branch or declaration, or a block printed as is.
 * The first line of `text` is indented by the layout to `level`; any later lines already carry their indentation.
 */
export interface Entry {
  /** Source offset of the construct's first character, used to place comments and blank lines. */
  readonly start: number;
  /** Nesting depth; one level is two spaces. */
  readonly level: number;
  readonly text: string;
  /** `true` when the first line of `text` carries its own indentation too (text blocks, action bodies, styles). */
  readonly absolute: boolean;
}

/** Indentation for `level`. */
export function indent(level: number): string {
  return "  ".repeat(level);
}

/** Builds an entry whose first line the layout indents. */
export function entry(start: number, level: number, text: string): Entry {
  return { start, level, text, absolute: false };
}

/**
 * Code that must stay on its line (in text, attributes and directive heads): Prettier's version when it fits
 * on one line, otherwise the code as written.
 */
export function inlineCode(ctx: PrintContext, code: ast.Code): string {
  const formatted = ctx.formatted.get(code);
  if (formatted !== undefined && !formatted.includes("\n")) return formatted;
  const written = verbatim(ctx.source, code);
  if (!written.slice(written.lastIndexOf("\n") + 1).includes("//")) return written;
  // A line comment at the end would swallow the `}` or `)` printed after it: keep the line break that followed.
  const text = ctx.source.text;
  const after = /^\s*/.exec(text.slice(code.span.end.offset))?.[0] ?? "";
  const closer = text[code.span.end.offset + after.length] ?? "";
  return after.includes("\n") && ")]},".includes(closer) && closer !== "" ? written + after : written;
}

/** Code that may span lines (imports): Prettier's version, which may break lines, or the code as written. */
export function blockCode(ctx: PrintContext, code: ast.Code): string {
  return ctx.formatted.get(code) ?? verbatim(ctx.source, code);
}

/** Display width of one line of text, measured as Prettier measures it (wide characters count twice). */
export function width(text: string): number {
  return util.getStringWidth(text);
}
