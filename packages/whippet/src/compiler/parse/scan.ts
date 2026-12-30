/**
 * A small lexical scanner for embedded TypeScript, used by the parser. It answers one question quickly
 * and without a full parse: where does this piece of code end? Brackets inside strings, template
 * literals, regular expressions and comments must not count, so the scanner tracks those states. It
 * never throws and runs in linear time, because the parser calls it on arbitrary (also fuzzed) input.
 */

/** The outcome of {@link scanCode}. */
export interface ScanResult {
  /** Offset where `visit` asked to stop, or the limit when it never did. */
  readonly stop: number;
  readonly stopped: boolean;
  /** Offset of the innermost bracket, string, template or comment still open at the limit, or `-1`. */
  readonly openAt: number;
}

/** Called for each character that is code, with the bracket depth before that character. */
export type Visit = (index: number, depth: number) => boolean;

const OPENERS = "([{";
const CLOSER_OF: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}" };
/** After these characters a `/` starts a regular expression rather than a division. */
const REGEX_AFTER = "(,=:[!&|?{};+-*%<>~^";
const REGEX_KEYWORDS = new Set([
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "case",
  "do",
  "else",
  "yield",
  "await",
]);

function isIdentifierChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 36 ||
    code > 127
  );
}

/**
 * Walks code from `from` to `limit`, calling `visit` at every character that is code: not inside a
 * string, comment, regular expression or template text. Identifiers are visited once, at their start.
 * A `${` inside a template counts as a bracket, so `depth` stays correct across nesting.
 *
 * @example
 * ```ts
 * // Find the first top-level comma.
 * scanCode("f(a, b), c", 0, 10, (i, depth) => depth === 0 && "f(a, b), c"[i] === ",").stop; // 7
 * ```
 */
export function scanCode(source: string, from: number, limit: number, visit: Visit): ScanResult {
  // Offsets of open brackets. A template `${` is stored as the offset of its `$`.
  const stack: number[] = [];
  let i = from;
  let previous = "";
  let previousWord = "";

  const open = (at: number): ScanResult => ({ stop: limit, stopped: false, openAt: at });

  /** Scans template text starting at `at`; returns the next offset, or -1 when it never ends. */
  const templateText = (at: number): number => {
    let j = at;
    while (j < limit) {
      const c = source[j];
      if (c === "\\") j += 2;
      else if (c === "`") return j + 1;
      else if (c === "$" && source[j + 1] === "{") {
        stack.push(j);
        return j + 2;
      } else j++;
    }
    return -1;
  };

  while (i < limit) {
    const c = source[i] ?? "";
    if (visit(i, stack.length)) return { stop: i, stopped: true, openAt: -1 };
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < limit && source[j] !== c && source[j] !== "\n") j += source[j] === "\\" ? 2 : 1;
      if (j >= limit) return open(i);
      // A line break ends an unterminated string; the TypeScript parser reports it with a better message.
      i = source[j] === c ? j + 1 : j;
      previous = "a";
    } else if (c === "`") {
      const next = templateText(i + 1);
      if (next === -1) return open(i);
      i = next;
      previous = "a";
    } else if (c === "/" && source[i + 1] === "/") {
      const end = source.indexOf("\n", i);
      i = end === -1 || end > limit ? limit : end;
    } else if (c === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      if (end === -1 || end + 2 > limit) return open(i);
      i = end + 2;
    } else if (c === "/" && (REGEX_AFTER.includes(previous) || REGEX_KEYWORDS.has(previousWord))) {
      i = skipRegex(source, i, limit);
      previous = "a";
      previousWord = "";
    } else if (OPENERS.includes(c)) {
      stack.push(i);
      previous = c;
      previousWord = "";
      i++;
    } else if (c === ")" || c === "]" || c === "}") {
      const top = stack[stack.length - 1];
      const topChar = top === undefined ? "" : (source[top] ?? "");
      if (c === "}" && topChar === "$") {
        stack.pop();
        const next = templateText(i + 1);
        if (next === -1) return open(top ?? i);
        i = next;
        previous = "a";
        continue;
      }
      // A closer that does not match is left for the TypeScript parser to report.
      if (top !== undefined && CLOSER_OF[topChar] === c) stack.pop();
      previous = c;
      previousWord = "";
      i++;
    } else if (isIdentifierChar(c.charCodeAt(0))) {
      let j = i + 1;
      while (j < limit && isIdentifierChar(source.charCodeAt(j))) j++;
      previousWord = source.slice(i, j);
      previous = REGEX_KEYWORDS.has(previousWord) ? "(" : "a";
      i = j;
    } else {
      previous = c;
      previousWord = "";
      i++;
    }
  }
  return open(stack[stack.length - 1] ?? -1);
}

function skipRegex(source: string, start: number, limit: number): number {
  let j = start + 1;
  let inClass = false;
  while (j < limit) {
    const c = source[j];
    if (c === "\n") return j;
    if (c === "\\") j += 2;
    else {
      if (c === "[") inClass = true;
      else if (c === "]") inClass = false;
      else if (c === "/" && !inClass) {
        j++;
        while (j < limit && isIdentifierChar(source.charCodeAt(j))) j++;
        return j;
      }
      j++;
    }
  }
  return Math.min(j, limit);
}

/** Result of {@link matchBracket}: `end` is just past the closer, or the limit when it is missing. */
export interface BracketMatch {
  readonly end: number;
  readonly closed: boolean;
  /** Where the unclosed construct starts, when `closed` is false. */
  readonly openAt: number;
}

/**
 * Finds the bracket that closes the one at `open`, skipping strings, comments and regexes.
 *
 * @example
 * ```ts
 * matchBracket('(a=")" b)', 0, 9); // { end: 9, closed: true, openAt: -1 }
 * ```
 */
export function matchBracket(source: string, open: number, limit: number): BracketMatch {
  const closer = CLOSER_OF[source[open] ?? ""];
  const result = scanCode(source, open, limit, (i, depth) => i > open && depth === 1 && source[i] === closer);
  if (result.stopped) return { end: result.stop + 1, closed: true, openAt: -1 };
  return { end: limit, closed: false, openAt: result.openAt === -1 ? open : result.openAt };
}

/**
 * Finds where a line of code ends: the first line break outside every bracket, string and comment.
 * This is how expressions continue over several lines until their brackets close.
 *
 * @example
 * ```ts
 * logicalLineEnd("[\n1\n]\nx", 0); // { end: 5, closed: true, openAt: -1 }
 * ```
 */
export function logicalLineEnd(source: string, from: number): BracketMatch {
  const result = scanCode(source, from, source.length, (i, depth) => depth === 0 && source[i] === "\n");
  if (result.stopped || result.openAt === -1) return { end: result.stop, closed: true, openAt: -1 };
  return { end: source.length, closed: false, openAt: result.openAt };
}

/**
 * Returns the first offset in `[from, to)` outside brackets, strings and comments where `test` holds,
 * or `-1`.
 *
 * @example
 * ```ts
 * findTopLevel("a(b, c), d", 0, 10, (i) => "a(b, c), d"[i] === ","); // 7
 * ```
 */
export function findTopLevel(source: string, from: number, to: number, test: (index: number) => boolean): number {
  const result = scanCode(source, from, to, (i, depth) => depth === 0 && test(i));
  return result.stopped ? result.stop : -1;
}

/**
 * Tests whether `word` stands alone at `index`, with whitespace before and after it.
 *
 * @example
 * ```ts
 * isSpacedWord("x in y", 2, "in"); // true
 * ```
 */
export function isSpacedWord(source: string, index: number, word: string): boolean {
  if (!source.startsWith(word, index)) return false;
  const before = source[index - 1];
  const after = source[index + word.length];
  return (before === " " || before === "\t") && (after === " " || after === "\t");
}
