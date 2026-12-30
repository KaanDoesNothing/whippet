/**
 * Text with `{expr}` interpolation: inline element text, `|` lines, text blocks and quoted attribute
 * values. `\{` writes a literal brace; everything else is literal text, including HTML.
 */
import type { Code, Template } from "../ast";
import { matchBracket } from "./scan";
import { codeAt, reportUnclosed } from "./code";
import { report, span, trimRange, type Context } from "./context";

/** A parsed template and where reading stopped. */
export interface TemplateRead {
  readonly template: Template;
  /** Just past the closing quote for quoted values, otherwise the limit. */
  readonly end: number;
}

/**
 * Reads a template from `start` up to `limit`, or up to the closing `quote` when one is given.
 * Unclosed braces and quotes are reported; the text read so far is kept.
 */
export function readTemplate(ctx: Context, start: number, limit: number, quote: string | null): TemplateRead {
  const { source } = ctx;
  const parts: (string | Code)[] = [];
  let text = "";
  let i = start;
  let closed = quote === null;
  while (i < limit) {
    const c = source[i];
    if (quote !== null && c === quote) {
      closed = true;
      break;
    }
    // `\{` and `\\` are the only escapes (decision 0007); any other backslash is literal.
    if (c === "\\" && (source[i + 1] === "{" || source[i + 1] === "\\")) {
      text += source[i + 1] ?? "";
      i += 2;
      continue;
    }
    if (c !== "{") {
      text += c ?? "";
      i++;
      continue;
    }
    const match = matchBracket(source, i, limit);
    if (!match.closed) {
      report(
        ctx,
        "WHIP1004",
        i,
        i + 1,
        "This `{` is never closed.",
        "Close the expression with `}`, or write `\\{` for a literal brace.",
      );
      text += source.slice(i, quote === null ? limit : findQuote(source, i, limit, quote));
      i = quote === null ? limit : findQuote(source, i, limit, quote);
      continue;
    }
    const [s, e] = trimRange(source, i + 1, match.end - 1);
    if (s === e) {
      report(
        ctx,
        "WHIP2005",
        i,
        match.end,
        "Empty `{}` in text.",
        "Put an expression between the braces, or write `\\{}` for literal braces.",
      );
    } else {
      if (text !== "") parts.push(text);
      text = "";
      parts.push(codeAt(ctx, s, e, "expression"));
    }
    i = match.end;
  }
  if (text !== "") parts.push(text);
  if (!closed) reportUnclosed(ctx, start - 1);
  const template: Template = { kind: "Template", parts, span: span(ctx, start, i) };
  return { template, end: quote !== null && closed ? i + 1 : i };
}

function findQuote(source: string, from: number, limit: number, quote: string): number {
  const at = source.indexOf(quote, from);
  return at === -1 || at > limit ? limit : at;
}
