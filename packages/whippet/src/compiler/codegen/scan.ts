/**
 * Small lexical helpers for embedded TypeScript that codegen and analysis need before a full syntax tree is
 * available to them (decision 0023): masking strings and comments, finding calls, and splitting a parameter
 * list. Regular expression literals are not recognized; a quote inside one can hide code from these helpers.
 */

/**
 * Returns `code` with the contents of strings, template literal text and comments replaced by spaces, so
 * searches only see code. Line breaks and `${...}` expressions are kept, and the length never changes.
 *
 * @example
 * ```ts
 * maskCode('a("x") // y'); // 'a("x")     ' with the x and the comment blanked
 * ```
 */
export function maskCode(code: string): string {
  const out = code.split("");
  const length = code.length;
  // For each open `${`, the brace depth at which its expression ends and template text resumes.
  const templates: number[] = [];
  let depth = 0;
  let i = 0;

  const blank = (index: number): void => {
    if (out[index] !== "\n") out[index] = " ";
  };

  const template = (start: number): number => {
    let j = start;
    while (j < length) {
      const char = code[j];
      if (char === "\\") {
        blank(j);
        blank(j + 1);
        j += 2;
      } else if (char === "`") {
        return j + 1;
      } else if (char === "$" && code[j + 1] === "{") {
        templates.push(depth);
        depth += 1;
        return j + 2;
      } else {
        blank(j);
        j += 1;
      }
    }
    return j;
  };

  while (i < length) {
    const char = code[i];
    const next = code[i + 1];
    if (char === "/" && next === "/") {
      while (i < length && code[i] !== "\n") blank(i++);
    } else if (char === "/" && next === "*") {
      const end = code.indexOf("*/", i + 2);
      const stop = end === -1 ? length : end + 2;
      while (i < stop) blank(i++);
    } else if (char === '"' || char === "'") {
      i += 1;
      while (i < length && code[i] !== char && code[i] !== "\n") {
        if (code[i] === "\\") blank(i++);
        blank(i++);
      }
      i += 1;
    } else if (char === "`") {
      i = template(i + 1);
    } else if (char === "}" && templates.at(-1) === depth - 1) {
      templates.pop();
      depth -= 1;
      i = template(i + 1);
    } else {
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      i += 1;
    }
  }
  return out.slice(0, length).join("");
}

/**
 * Finds calls of a plain function name, such as `pending(...)`, ignoring strings, comments and member calls
 * like `x.pending()`. Returns the offset of each name in `code`.
 *
 * @example
 * ```ts
 * findCalls("pending(save) || x.pending()", "pending"); // [0]
 * ```
 */
export function findCalls(code: string, name: string): number[] {
  const pattern = new RegExp(`(?<![\\w$.])${name}\\s*\\(`, "g");
  return [...maskCode(code).matchAll(pattern)].map((match) => match.index);
}

/** One parameter of a `@component Name(params)` list. Strings are slices of the original code. */
export interface Param {
  readonly name: string;
  readonly optional: boolean;
  readonly type: string | null;
  readonly defaultValue: string | null;
  /** Offset of the parameter in the parameter list, for error positions. */
  readonly offset: number;
  /** A `...attrs` line of `@props` (decision 0652); local components have none. */
  readonly rest?: true;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const OPEN = new Set(["(", "[", "{"]);
const CLOSE = new Set([")", "]", "}"]);

/** Splits at top-level commas. `<` and `>` count as brackets only inside a type, where they cannot compare. */
function splitTopLevel(code: string, masked: string): { text: string; offset: number }[] {
  const pieces: { text: string; offset: number }[] = [];
  let depth = 0;
  let inType = false;
  let start = 0;
  for (let i = 0; i < masked.length; i += 1) {
    const char = masked[i] ?? "";
    const prev = masked[i - 1] ?? "";
    const next = masked[i + 1] ?? "";
    if (OPEN.has(char) || (inType && char === "<")) depth += 1;
    else if (CLOSE.has(char) || (inType && char === ">" && prev !== "=")) depth -= 1;
    else if (depth === 0 && char === ":") inType = true;
    else if (depth === 0 && char === "=" && next !== ">" && next !== "=" && !"=!<>".includes(prev)) {
      inType = false;
    } else if (depth === 0 && char === ",") {
      pieces.push({ text: code.slice(start, i), offset: start });
      start = i + 1;
      inType = false;
    }
  }
  pieces.push({ text: code.slice(start), offset: start });
  return pieces.filter((piece) => piece.text.trim() !== "");
}

/** Finds the first top-level occurrence of `char` that is not part of `=>`, `==`, `>=` and the like. */
function topLevelIndex(masked: string, char: ":" | "="): number {
  let depth = 0;
  for (let i = 0; i < masked.length; i += 1) {
    const c = masked[i] ?? "";
    if (OPEN.has(c) || c === "<") depth += 1;
    else if (CLOSE.has(c) || (c === ">" && masked[i - 1] !== "=")) depth -= 1;
    else if (depth === 0 && c === char) {
      if (char === ":") return i;
      const next = masked[i + 1] ?? "";
      const prev = masked[i - 1] ?? "";
      if (next !== ">" && next !== "=" && !"=!<>".includes(prev)) return i;
    }
  }
  return -1;
}

/**
 * Splits a `@component` parameter list such as `label: string, href?: string = "/"` into parameters.
 * Returns the offset of the first invalid parameter instead when a name is not a plain identifier.
 *
 * @example
 * ```ts
 * splitParams("label: string, href?: string");
 * // { params: [{ name: "label", optional: false, type: "string", ... }, { name: "href", optional: true, ... }] }
 * ```
 */
export function splitParams(code: string): { params: Param[] } | { error: number } {
  const params: Param[] = [];
  for (const piece of splitTopLevel(code, maskCode(code))) {
    const masked = maskCode(piece.text);
    const equals = topLevelIndex(masked, "=");
    const head = equals === -1 ? piece.text : piece.text.slice(0, equals);
    const defaultValue = equals === -1 ? null : piece.text.slice(equals + 1).trim();
    const colon = topLevelIndex(maskCode(head), ":");
    let name = (colon === -1 ? head : head.slice(0, colon)).trim();
    const type = colon === -1 ? null : head.slice(colon + 1).trim();
    const optional = name.endsWith("?");
    if (optional) name = name.slice(0, -1).trimEnd();
    const leading = piece.text.length - piece.text.trimStart().length;
    if (!IDENTIFIER.test(name) || type === "" || defaultValue === "") return { error: piece.offset + leading };
    params.push({ name, optional, type, defaultValue, offset: piece.offset + leading });
  }
  return { params };
}
