/**
 * The Whippet parser: `.whip` source text in, syntax tree and diagnostics out. It is pure, never
 * throws, and recovers from errors so one run reports as many problems as it can find.
 */
import type { File } from "./ast";
import type { Diagnostic } from "./diagnostics";
import { lex } from "./lexer";
import { parseBlock } from "./parse/block";
import { createContext, span } from "./parse/context";

export { sourceOffset } from "./parse/code";

/**
 * Result of {@link parse}. The tree is always complete enough to walk, even when there are errors.
 *
 * @example
 * ```ts
 * const { file, diagnostics }: ParseResult = parse(source, "Card.whip");
 * file.body.length; // walkable even when diagnostics is not empty
 * ```
 */
export interface ParseResult {
  readonly file: File;
  readonly diagnostics: Diagnostic[];
}

/**
 * Parses one `.whip` file.
 *
 * @example
 * ```ts
 * const { file, diagnostics } = parse("@props\n  name: string\n\nh1 Hello {name}", "Hello.whip");
 * file.body[0]?.kind; // "Element"
 * diagnostics.length; // 0
 * ```
 */
export function parse(source: string, filename: string): ParseResult {
  const { lines } = lex(source);
  const ctx = createContext(source, filename, lines);
  const body = parseBlock(ctx, 0);
  const { imports, props, route, server, client, style } = ctx.sections;
  const file: File = {
    kind: "File",
    imports,
    props,
    route,
    server,
    client,
    style,
    body,
    span: span(ctx, 0, source.length),
  };
  const diagnostics = ctx.diagnostics.sort((a, b) => a.span.start.offset - b.span.start.offset);
  return { file, diagnostics };
}
