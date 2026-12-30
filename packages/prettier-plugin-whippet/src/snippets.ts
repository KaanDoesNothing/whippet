/**
 * Small, pure checks on Prettier's output for one piece of embedded code. Each returns the text to use, or
 * `null` to keep the code as written. Keeping code as written is always safe, so every doubt returns `null`.
 */

/** True when code holds something that looks like a comment, which Prettier may move. */
export function hasComment(code: string): boolean {
  return code.includes("//") || code.includes("/*");
}

/**
 * An expression that stays on its line: Prettier's output when it is one line.
 *
 * @example
 * ```ts
 * oneLine("a + b\n"); // "a + b"
 * oneLine("[\n  1,\n]"); // null
 * ```
 */
export function oneLine(output: string): string | null {
  const text = output.trim();
  return text === "" || text.includes("\n") ? null : text;
}

/**
 * An `on:` handler: statements printed by Prettier with semicolons, one per line, joined into one line with
 * `; ` and without the final semicolon, as handlers are written.
 *
 * @example
 * ```ts
 * joinStatements("remove(id);\nconfirming = null;\n", false); // "remove(id); confirming = null"
 * ```
 */
export function joinStatements(output: string, hasTemplate: boolean): string | null {
  const lines = output.trim().split("\n");
  // A line break inside a template literal is content; joining it would change the string.
  if (lines.length > 1 && hasTemplate) return null;
  const simple = lines.every((line) => line.endsWith(";") && line.trim() !== ";" && !/^[\s)\]}]/.test(line));
  return simple ? lines.join(" ").slice(0, -1) : null;
}

/**
 * Code that had to be wrapped to be parsed (a loop variable as `for (const … of x);`), without the wrapper.
 *
 * @example
 * ```ts
 * unwrap("for (const { a, b } of x);\n", "for (const ", " of x);"); // "{ a, b }"
 * ```
 */
export function unwrap(output: string, prefix: string, suffix: string): string | null {
  const text = oneLine(output);
  if (text?.startsWith(prefix) !== true || !text.endsWith(suffix)) return null;
  const inner = text.slice(prefix.length, text.length - suffix.length);
  return inner === "" ? null : inner;
}
