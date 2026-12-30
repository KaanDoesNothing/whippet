/**
 * Offsets to ESLint locations (1-based lines, 0-based columns).
 */
import type { Location, Point } from "./es-node";

/** Turns offsets into points for one source text. */
export type Locator = (offset: number) => Point;

/**
 * A locator for `source`. Lines end at `\n`; a `\r` before it counts as a column of the line, as in ESLint.
 *
 * @example
 * ```ts
 * createLocator("a\nbc")(3); // { line: 2, column: 1 }
 * ```
 */
export function createLocator(source: string): Locator {
  const starts = [0];
  for (let i = source.indexOf("\n"); i !== -1; i = source.indexOf("\n", i + 1)) starts.push(i + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((starts[middle] ?? 0) <= offset) low = middle;
      else high = middle - 1;
    }
    return { line: low + 1, column: offset - (starts[low] ?? 0) };
  };
}

/**
 * The location of `[from, to)`.
 *
 * @example
 * ```ts
 * locationOf(createLocator("ab"), 0, 2); // { start: { line: 1, column: 0 }, end: { line: 1, column: 2 } }
 * ```
 */
export function locationOf(locate: Locator, from: number, to: number): Location {
  return { start: locate(from), end: locate(to) };
}
