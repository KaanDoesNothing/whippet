/**
 * A small cache with a size limit and an age limit, for prefetched pages and for the pages back and forward
 * return to (decision 0314). The oldest entry goes first when it is full. The clock is passed in, so the rules are
 * tested without waiting.
 */

/**
 * A cache of at most `size` values, each valid for `maxAge` milliseconds.
 *
 * @example
 * ```ts
 * const cache = new PageCache<string>(10, 30_000, () => Date.now());
 * cache.set("/about", html);
 * cache.take("/about"); // html, and the entry is gone
 * ```
 */
export class PageCache<T> {
  readonly #entries = new Map<string, { readonly value: T; readonly at: number }>();

  constructor(
    private readonly size: number,
    private readonly maxAge: number,
    private readonly now: () => number,
  ) {}

  /** Stores `value` under `key`, replacing an older one and dropping the oldest entry when full. */
  set(key: string, value: T): void {
    if (this.size <= 0) return;
    this.#entries.delete(key);
    this.#entries.set(key, { value, at: this.now() });
    while (this.#entries.size > this.size) {
      const oldest = this.#entries.keys().next();
      if (oldest.done === true) break;
      this.#entries.delete(oldest.value);
    }
  }

  /** The value under `key` while it is fresh, without removing it. */
  get(key: string): T | undefined {
    const entry = this.#entries.get(key);
    if (entry === undefined) return undefined;
    if (this.now() - entry.at > this.maxAge) {
      this.#entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  /** The value under `key` while it is fresh, removed so it is used once. */
  take(key: string): T | undefined {
    const value = this.get(key);
    this.#entries.delete(key);
    return value;
  }

  /** Forgets every entry. */
  clear(): void {
    this.#entries.clear();
  }
}
