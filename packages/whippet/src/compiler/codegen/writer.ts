/**
 * Collects generated statements. Consecutive literal HTML and expressions are merged into one
 * `$o += ...;` statement, so static markup costs a single string append at render time.
 */
import type { Code } from "../ast";

export interface Writer {
  readonly lines: string[];
  indent: number;
  /** JavaScript operands waiting to be appended to `$o`. */
  parts: string[];
  /** Literal HTML not yet turned into an operand. */
  html: string;
  /** Shared by every writer of one file, so generated names are unique and deterministic. */
  readonly counter: { next: number };
  /** Writes content passed to a component, which may render inside another browser root (decision 0672). */
  closure: boolean;
  /**
   * Writes a client-rendered block (decision 0501) when set: collects the pieces of the block helpers its code
   * uses beyond `whippet:template`, which the client module then imports (decision 0682).
   */
  pieces: Set<TemplatePiece> | null;
}

/** A piece of the block helpers of its own: `tag` is `whippet:template-tag`, `spread` `whippet:template-spread`. */
export type TemplatePiece = "tag" | "spread";

/**
 * A writer starting at `indent`, sharing `counter` with its parent when given.
 *
 * @example
 * ```ts
 * const w = createWriter(2);
 * ```
 */
export function createWriter(indent: number, counter: { next: number } = { next: 0 }): Writer {
  return { lines: [], indent, parts: [], html: "", counter, closure: false, pieces: null };
}

/** Appends literal HTML. */
export function html(w: Writer, text: string): void {
  w.html += text;
}

/** Appends a JavaScript expression that evaluates to HTML. */
export function expr(w: Writer, js: string): void {
  if (w.html !== "") w.parts.push(JSON.stringify(w.html));
  w.html = "";
  w.parts.push(js);
}

/** Writes pending output as one `$o += ...;` statement. */
export function flush(w: Writer): void {
  if (w.html !== "") w.parts.push(JSON.stringify(w.html));
  if (w.parts.length > 0) w.lines.push(`${"  ".repeat(w.indent)}$o += ${w.parts.join(" + ")};`);
  w.parts = [];
  w.html = "";
}

/** Writes a statement after flushing pending output. */
export function line(w: Writer, code: string): void {
  flush(w);
  w.lines.push(`${"  ".repeat(w.indent)}${code}`);
}

/** Writes `header {`, the body one level deeper, then `}`. */
export function block(w: Writer, header: string, body: () => void): void {
  line(w, header === "" ? "{" : `${header} {`);
  w.indent += 1;
  body();
  flush(w);
  w.indent -= 1;
  line(w, "}");
}

/** A new name such as `$i3`. */
export function fresh(w: Writer, prefix: string): string {
  w.counter.next += 1;
  return `${prefix}${w.counter.next}`;
}

/**
 * Embedded TypeScript as an operand, wrapped in parentheses. A line comment at the end would swallow the
 * closing parenthesis, so code containing `//` gets a line break before it.
 *
 * @example
 * ```ts
 * js(code); // "(user.name)"
 * ```
 */
export function js(code: Code): string {
  return `(${code.code}${code.code.includes("//") ? "\n" : ""})`;
}
