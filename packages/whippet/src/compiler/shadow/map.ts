/**
 * Maps positions in shadow TypeScript back to the `.whip` source.
 */
import type { ShadowMapping } from "./emitter";

/**
 * A `.whip` range found for a shadow range, with the mapping it came from.
 *
 * @example
 * ```ts
 * const range: MappedRange = { start: 30, end: 35, mapping };
 * source.slice(range.start, range.end); // the .whip text a type error points at
 * ```
 */
export interface MappedRange {
  readonly start: number;
  readonly end: number;
  readonly mapping: ShadowMapping;
}

/** The mapping that contains `offset`, preferring the innermost (latest) one. Mappings never nest today. */
function containing(mappings: readonly ShadowMapping[], offset: number): ShadowMapping | null {
  let low = 0;
  let high = mappings.length - 1;
  let found: ShadowMapping | null = null;
  // Mappings are written in shadow order, so they are sorted by `shadowStart`.
  while (low <= high) {
    const middle = (low + high) >> 1;
    const mapping = mappings[middle];
    if (mapping === undefined) break;
    if (mapping.shadowStart <= offset) {
      if (offset < mapping.shadowEnd || (offset === mapping.shadowEnd && mapping.shadowStart === offset)) {
        found = mapping;
      }
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

function linear(mapping: ShadowMapping): boolean {
  return mapping.shadowEnd - mapping.shadowStart === mapping.sourceEnd - mapping.sourceStart;
}

/**
 * Maps the shadow range `[start, end)` to the `.whip` source, or returns `null` when `start` lies in
 * generated scaffold. The end is clamped to the mapping that holds the start, so a range never spills
 * into unrelated source text.
 *
 * @example
 * ```ts
 * const range = mapShadowRange(result.mappings, diagnostic.start, diagnostic.start + diagnostic.length);
 * if (range !== null) positionAt(source, range.start);
 * ```
 */
export function mapShadowRange(mappings: readonly ShadowMapping[], start: number, end: number): MappedRange | null {
  const first = containing(mappings, start);
  if (first === null) return null;
  const from = linear(first) ? first.sourceStart + (start - first.shadowStart) : first.sourceStart;
  const last = end > start ? containing(mappings, end - 1) : first;
  let to: number;
  if (last === null || last.sourceEnd < from) {
    to = linear(first) ? Math.min(first.sourceEnd, from + Math.max(end - start, 1)) : first.sourceEnd;
  } else if (linear(last)) {
    to = last.sourceStart + (end - last.shadowStart);
  } else {
    to = last.sourceEnd;
  }
  return { start: from, end: Math.max(to, from), mapping: first };
}

/**
 * Maps one shadow offset to a `.whip` offset, or `null` inside generated scaffold.
 *
 * @example
 * ```ts
 * mapShadowOffset(result.mappings, 120); // 37
 * ```
 */
export function mapShadowOffset(mappings: readonly ShadowMapping[], offset: number): number | null {
  return mapShadowRange(mappings, offset, offset)?.start ?? null;
}
