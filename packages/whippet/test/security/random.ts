/**
 * A seeded generator for the security fuzz tests, so a failure reproduces from its seed and iteration.
 */

/** mulberry32: small, fast, and good enough to pick fragments. Returns numbers in [0, 1). */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One item of a non-empty list, picked by `next`. */
export function pick<T>(next: () => number, items: readonly T[]): T {
  if (items.length === 0) throw new Error("pick() needs a non-empty list.");
  // The index is in range for a non-empty list, and the list may itself hold `undefined`.
  return items[Math.floor(next() * items.length)] as T;
}

/** Between 1 and `max` fragments joined together. */
export function joinPicks(next: () => number, items: readonly string[], max: number): string {
  let out = "";
  const count = 1 + Math.floor(next() * max);
  for (let i = 0; i < count; i++) out += pick(next, items);
  return out;
}
