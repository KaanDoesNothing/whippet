/**
 * `//` comment lines. The parser skips them, so the syntax tree has no record of them (decision 0070): they are
 * found here from the source. A line starting with `//` is a comment unless it lies inside embedded code (where
 * it is a TypeScript comment and part of the code), a text block (where it is text), a stylesheet, or an
 * attribute list (whose comments the head printer keeps).
 */
import type { ast } from "whippet-lang/compiler";
import { attributeList } from "./print/attributes";
import type { Source } from "./source";
import { eachCode, eachNode } from "./walk";

/** A comment line of the markup or a section. */
export interface Comment {
  /** Offset of the `//`. */
  readonly start: number;
  /** The comment without indentation or trailing spaces. */
  readonly text: string;
  /** The level its indentation was written at, rounded down. */
  readonly level: number;
}

function coveredRanges(source: Source, file: ast.File): [number, number][] {
  const ranges: [number, number][] = [];
  eachCode(file, (code) => {
    ranges.push([code.span.start.offset, code.span.end.offset]);
  });
  if (file.style !== null) ranges.push([file.style.span.start.offset, file.style.span.end.offset]);
  eachNode(file.body, (node) => {
    if ((node.kind === "Text" && node.source === "block") || node.kind === "Markdown") {
      ranges.push([node.span.start.offset, node.span.end.offset]);
    } else if (node.kind === "Element" || node.kind === "ComponentCall") {
      const list = attributeList(source.text, node);
      if (list !== null) ranges.push([list.open, list.close]);
    }
  });
  return ranges;
}

/**
 * Finds the comment lines of a file, in source order.
 *
 * @example
 * ```ts
 * findComments(indexLines(text), parse(text, "A.whip").file);
 * // for "// Note\np Hi": [{ start: 0, text: "// Note", level: 0 }]
 * ```
 */
export function findComments(source: Source, file: ast.File): Comment[] {
  const ranges = coveredRanges(source, file);
  const comments: Comment[] = [];
  const { text } = source;
  source.lineStarts.forEach((lineStart, index) => {
    let start = lineStart;
    while (text[start] === " " || text[start] === "\t") start++;
    if (!text.startsWith("//", start)) return;
    if (ranges.some(([from, to]) => start >= from && start < to)) return;
    const end = source.lineStarts[index + 1] ?? text.length;
    comments.push({ start, text: text.slice(start, end).trimEnd(), level: Math.floor((start - lineStart) / 2) });
  });
  return comments;
}
