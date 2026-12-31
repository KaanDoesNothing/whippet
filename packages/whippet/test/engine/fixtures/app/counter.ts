/** Counts renders, so tests can tell a cached answer from a fresh one. */
let count = 0;

export function next(): number {
  count += 1;
  return count;
}
