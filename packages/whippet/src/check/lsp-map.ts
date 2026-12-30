/**
 * Maps `.whip` source offsets into shadow TypeScript: the reverse of `mapShadowRange`, for editor features
 * that start at the cursor (hover, go to definition, completion) and ask TypeScript about the shadow.
 *
 * Kept apart from `compiler/shadow` because only the language server needs it (decision 0231).
 */
import type { ShadowMapping } from "../compiler/shadow";

/** A shadow offset found for a source offset, with the mapping it came from. */
export interface ShadowOffset {
  readonly offset: number;
  readonly mapping: ShadowMapping;
}

function linear(mapping: ShadowMapping): boolean {
  return mapping.shadowEnd - mapping.shadowStart === mapping.sourceEnd - mapping.sourceStart;
}

// Lower is better. A mapping that holds the offset strictly beats one the offset only touches at its end (the
// cursor just after a name), and a character-for-character copy beats a stand-in such as the braces of a props
// object, which map to a component name as a whole.
function rank(mapping: ShadowMapping, offset: number): number {
  const touching = offset === mapping.sourceEnd && mapping.sourceEnd > mapping.sourceStart ? 1 : 0;
  return touching * 2 + (linear(mapping) ? 0 : 1);
}

/**
 * Maps a `.whip` offset to the shadow, or returns `null` when no embedded code covers it (plain markup, text,
 * section keywords). When the same source is copied more than once, as a prop name is in the props type and in
 * the destructuring, the first copy in the shadow wins.
 *
 * @example
 * ```ts
 * const at = mapSourceOffset(result.mappings, document.offsetAt(position));
 * if (at !== null) service.getQuickInfoAtPosition("Login.whip.ts", at.offset);
 * ```
 */
export function mapSourceOffset(mappings: readonly ShadowMapping[], offset: number): ShadowOffset | null {
  let best: ShadowMapping | null = null;
  let bestRank = Number.POSITIVE_INFINITY;
  for (const mapping of mappings) {
    if (offset < mapping.sourceStart || offset > mapping.sourceEnd) continue;
    const score = rank(mapping, offset);
    if (score < bestRank) {
      best = mapping;
      bestRank = score;
    }
  }
  if (best === null) return null;
  const into = linear(best) ? offset - best.sourceStart : 0;
  return { offset: best.shadowStart + into, mapping: best };
}
