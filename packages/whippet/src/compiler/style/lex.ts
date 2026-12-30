/**
 * The few lexical rules of CSS that the style scoper needs: strings, comments, escapes and bracket nesting. It
 * never tokenizes values; it only finds where preludes, blocks and selector parts start and end.
 */

/**
 * The index just past a string, comment or escape starting at `i`, or `i` when none starts there. An unclosed
 * string or comment runs to `end`, as in the CSS syntax spec.
 *
 * @example
 * ```ts
 * skipAtom('"a{" b', 0, 6); // 4
 * ```
 */
export function skipAtom(css: string, i: number, end: number): number {
  const char = css[i];
  if (char === "\\") return Math.min(i + 2, end);
  if (char === "/" && css[i + 1] === "*") {
    const close = css.indexOf("*/", i + 2);
    return close === -1 || close + 2 > end ? end : close + 2;
  }
  if (char === '"' || char === "'") {
    let j = i + 1;
    while (j < end && css[j] !== char && css[j] !== "\n") j += css[j] === "\\" ? 2 : 1;
    return Math.min(j + 1, end);
  }
  return i;
}

/** Where the scan stopped and on which character: `{`, `;`, `}` or `""` at `end`. */
export interface Stop {
  readonly index: number;
  readonly char: "{" | ";" | "}" | "";
}

/**
 * Finds the first `{`, `;` or `}` outside strings, comments, parentheses and brackets, from `i` up to `end`.
 *
 * @example
 * ```ts
 * findStop("a[x='{'] { }", 0, 12); // { index: 9, char: "{" }
 * ```
 */
export function findStop(css: string, i: number, end: number): Stop {
  let depth = 0;
  let j = i;
  while (j < end) {
    const skipped = skipAtom(css, j, end);
    if (skipped !== j) {
      j = skipped;
      continue;
    }
    const char = css[j];
    if (char === "(" || char === "[") depth += 1;
    else if ((char === ")" || char === "]") && depth > 0) depth -= 1;
    else if (depth === 0 && (char === "{" || char === ";" || char === "}")) return { index: j, char };
    j += 1;
  }
  return { index: end, char: "" };
}

/**
 * The index of the `}` that closes the block opened at `open`, or `-1` when the block is never closed before
 * `end`.
 *
 * @example
 * ```ts
 * matchBrace("a { b { } }", 2, 11); // 10
 * ```
 */
export function matchBrace(css: string, open: number, end: number): number {
  let depth = 0;
  let j = open;
  while (j < end) {
    const skipped = skipAtom(css, j, end);
    if (skipped !== j) {
      j = skipped;
      continue;
    }
    if (css[j] === "{") depth += 1;
    else if (css[j] === "}") {
      depth -= 1;
      if (depth === 0) return j;
    }
    j += 1;
  }
  return -1;
}

/**
 * The index of the first character from `i` that is neither whitespace nor part of a comment.
 *
 * @example
 * ```ts
 * skipTrivia("  a", 0, 3); // 2
 * ```
 */
export function skipTrivia(css: string, i: number, end: number): number {
  let j = i;
  while (j < end) {
    if (/\s/.test(css[j] ?? "")) j += 1;
    else if (css[j] === "/" && css[j + 1] === "*") j = skipAtom(css, j, end);
    else break;
  }
  return j;
}

/**
 * `text` with every comment removed, leaving strings alone.
 *
 * @example
 * ```ts
 * stripComments(".a /" + "* x *" + "/ .b"); // ".a  .b"
 * ```
 */
export function stripComments(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const next = skipAtom(text, i, text.length);
    if (next === i) {
      out += text[i] ?? "";
      i += 1;
    } else {
      if (text[i] !== "/") out += text.slice(i, next);
      i = next;
    }
  }
  return out;
}
