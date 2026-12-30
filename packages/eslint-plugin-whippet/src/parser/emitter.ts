/**
 * Writes the virtual TypeScript module and its mapping table together, so every mapped range is recorded at
 * the exact offset where it is written.
 */
import type { Segment } from "./mapping";
import type { Code } from "./whip-ast";

/** Mutable state of one virtual module being written. */
export interface Emitter {
  readonly chunks: string[];
  readonly segments: Segment[];
  length: number;
}

/**
 * A fresh emitter.
 *
 * @example
 * ```ts
 * const e = createEmitter();
 * emit(e, "(");
 * e.length; // 1
 * ```
 */
export function createEmitter(): Emitter {
  return { chunks: [], segments: [], length: 0 };
}

/** Appends generated text that stands for nothing in the source. */
export function emit(e: Emitter, text: string): void {
  e.chunks.push(text);
  e.length += text.length;
}

/**
 * Appends `text` standing for the source range `[from, to)`. When the lengths differ (`function` written for
 * `action`), only the ends of the range map.
 */
export function emitMapped(e: Emitter, text: string, from: number, to: number = from + text.length): void {
  e.segments.push({ from: e.length, to: e.length + text.length, sourceFrom: from, sourceTo: to });
  emit(e, text);
}

/**
 * Appends embedded code. `Code.code` has its common indentation removed, so each line maps on its own,
 * through `lineStarts`.
 */
export function emitCode(e: Emitter, code: Code): void {
  const lines = code.code.split("\n");
  lines.forEach((line, i) => {
    if (i > 0) emit(e, "\n");
    if (line.length > 0) emitMapped(e, line, code.lineStarts[i] ?? code.span.start.offset);
  });
}

/** The finished module text. */
export function emitted(e: Emitter): string {
  return e.chunks.join("");
}
