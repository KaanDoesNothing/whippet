/**
 * Whippet's own `//` comment lines. The compiler drops them, but ESLint needs them as comments so that
 * `// eslint-disable-next-line` works in markup, and rules such as `no-raw-html` can read them.
 */
import type { EsNode } from "./es-node";
import { locationOf, type Locator } from "./lines";
import type { File } from "./whip-ast";

/** Ranges that hold code or text, where `//` is content, not a Whippet comment. */
function contentRanges(file: File): [number, number][] {
  const ranges: [number, number][] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (typeof value !== "object" || value === null) return;
    if ("kind" in value && (value.kind === "Code" || value.kind === "Template") && "span" in value) {
      const { span } = value as { span: File["span"] }; // Every node with `kind` "Code" or "Template" has a span.
      ranges.push([span.start.offset, span.end.offset]);
      return;
    }
    for (const child of Object.values(value)) visit(child);
  };
  visit(file);
  return ranges;
}

/**
 * Every line whose content starts with `//` outside embedded code and text, as ESLint `Line` comments.
 *
 * @example
 * ```ts
 * whipComments("// note\np Hi", file, locate)[0]?.value; // " note"
 * ```
 */
export function whipComments(source: string, file: File, locate: Locator): EsNode[] {
  const inside = contentRanges(file);
  const comments: EsNode[] = [];
  let lineStart = 0;
  while (lineStart <= source.length) {
    const newline = source.indexOf("\n", lineStart);
    const rawEnd = newline === -1 ? source.length : newline;
    const end = source[rawEnd - 1] === "\r" ? rawEnd - 1 : rawEnd;
    let i = lineStart;
    while (source[i] === " " || source[i] === "\t") i++;
    if (source.startsWith("//", i) && !inside.some(([from, to]) => i >= from && i < to)) {
      comments.push({
        type: "Line",
        value: source.slice(i + 2, end),
        range: [i, end],
        loc: locationOf(locate, i, end),
      });
    }
    if (newline === -1) break;
    lineStart = newline + 1;
  }
  return comments;
}
