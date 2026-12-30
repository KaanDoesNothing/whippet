/**
 * Text with `{expr}` interpolation. Literal text is content, so it is copied from the source exactly, escapes
 * included; only the code between the braces is replaced by its formatted version.
 */
import type { ast } from "whippet-lang/compiler";
import { inlineCode, type PrintContext } from "./context";

/**
 * Prints a template as written, with each interpolation's code formatted and the spaces inside its braces removed.
 *
 * @example
 * ```ts
 * // For the source `Hi { name }!`:
 * printTemplate(ctx, template); // "Hi {name}!"
 * ```
 */
export function printTemplate(ctx: PrintContext, template: ast.Template): string {
  const text = ctx.source.text;
  let out = "";
  let cursor = template.span.start.offset;
  for (const part of template.parts) {
    if (typeof part === "string") continue;
    const open = braceBefore(text, part.span.start.offset);
    const close = braceAfter(text, part.span.end.offset);
    out += `${text.slice(cursor, open)}{${inlineCode(ctx, part)}}`;
    cursor = close + 1;
  }
  return out + text.slice(cursor, template.span.end.offset);
}

/** The `{` opening the interpolation whose code starts at `start`; only whitespace lies between. */
function braceBefore(text: string, start: number): number {
  let i = start - 1;
  while (i > 0 && text[i] !== "{") i--;
  return i;
}

/** The `}` closing the interpolation whose code ends at `end`. */
function braceAfter(text: string, end: number): number {
  let i = end;
  while (i < text.length && text[i] !== "}") i++;
  return i;
}

/**
 * The literal text of a template, without its interpolations, to choose a quote character that does not
 * appear in it.
 */
export function literalText(template: ast.Template): string {
  return template.parts.filter((part) => typeof part === "string").join("");
}
