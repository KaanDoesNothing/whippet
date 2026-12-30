/**
 * The table that maps offsets in the virtual TypeScript module back to the `.whip` source.
 *
 * Each segment covers text copied from the source (or a name standing for a source range). Segments are
 * recorded in the order they are written, so they are sorted by their virtual start.
 */

/** One copied range: virtual `[from, to)` stands for source `[sourceFrom, sourceTo)`. */
export interface Segment {
  readonly from: number;
  readonly to: number;
  readonly sourceFrom: number;
  readonly sourceTo: number;
}

function isLinear(segment: Segment): boolean {
  return segment.to - segment.from === segment.sourceTo - segment.sourceFrom;
}

/** The last segment whose start is at or before `offset`. */
function segmentBefore(segments: readonly Segment[], offset: number): Segment | null {
  let low = 0;
  let high = segments.length - 1;
  let found: Segment | null = null;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const segment = segments[middle];
    if (segment === undefined) break;
    if (segment.from <= offset) {
      found = segment;
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

/**
 * Maps the virtual offset where a node starts, or returns `null` for generated scaffolding.
 *
 * @example
 * ```ts
 * mapStart([{ from: 10, to: 15, sourceFrom: 40, sourceTo: 45 }], 12); // 42
 * ```
 */
export function mapStart(segments: readonly Segment[], offset: number): number | null {
  const segment = segmentBefore(segments, offset);
  if (segment === null || offset >= segment.to) return null;
  return isLinear(segment) ? segment.sourceFrom + (offset - segment.from) : segment.sourceFrom;
}

/**
 * Maps the virtual offset where a node ends (exclusive), or returns `null` for generated scaffolding.
 *
 * @example
 * ```ts
 * mapEnd([{ from: 10, to: 15, sourceFrom: 40, sourceTo: 45 }], 15); // 45
 * ```
 */
export function mapEnd(segments: readonly Segment[], offset: number): number | null {
  const segment = segmentBefore(segments, offset - 1);
  if (segment === null || offset > segment.to || offset <= segment.from) return null;
  return isLinear(segment) ? segment.sourceFrom + (offset - segment.from) : segment.sourceTo;
}
