/**
 * A small cache with a size limit and an age limit, for prefetched pages and for the pages back and forward
 * return to (decision 0314). The oldest entry goes first when it is full. The clock is passed in, so the rules are
 * tested without waiting. Plain functions over a `Map`, which minify smaller than a class (decision 0804).
 */

/** A cache made by {@link pageCache}. */
export interface PageCache<T> {
  /** Stores `value` under `key`, replacing an older one and dropping the oldest entry when full. */
  readonly set: (key: string, value: T) => void;
  /** The value under `key` while it is fresh, without removing it. */
  readonly get: (key: string) => T | undefined;
  /** The value under `key` while it is fresh, removed so it is used once. */
  readonly take: (key: string) => T | undefined;
}

/**
 * A cache of at most `size` values, each valid for `maxAge` milliseconds.
 *
 * @example
 * ```ts
 * const cache = pageCache<string>(10, 30_000, () => Date.now());
 * cache.set("/about", html);
 * cache.take("/about"); // html, and the entry is gone
 * ```
 */
export function pageCache<T>(size: number, maxAge: number, now: () => number): PageCache<T> {
  const entries = new Map<string, { readonly value: T; readonly at: number }>();
  const get = (key: string): T | undefined => {
    const entry = entries.get(key);
    if (entry !== undefined && now() - entry.at <= maxAge) return entry.value;
    entries.delete(key);
    return undefined;
  };
  return {
    set(key, value) {
      entries.delete(key);
      entries.set(key, { value, at: now() });
      // Map keys keep insertion order, so the first is the oldest.
      for (const oldest of entries.keys()) {
        if (entries.size <= size) break;
        entries.delete(oldest);
      }
    },
    get,
    take(key) {
      const value = get(key);
      entries.delete(key);
      return value;
    },
  };
}
