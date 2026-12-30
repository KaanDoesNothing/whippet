/**
 * A token bucket per key, for the playground's `live.rateLimit` hook (decision 0337). Each compile is one action,
 * and typing calls one every 400 ms at most, so a visitor never notices the limit; a script that posts in a loop
 * gets `429 Too Many Requests` once its bucket is empty.
 */

/** How many requests a key may burst, and how fast its bucket refills. */
export interface LimitOptions {
  readonly capacity: number;
  readonly perSecond: number;
  /** Keys kept at most; the oldest are forgotten first, so memory stays bounded. */
  readonly maxKeys?: number;
  /** The clock, in milliseconds. Tests pass their own. */
  readonly now?: () => number;
}

/** Takes one token for a key: `true` when it had one, `false` when the key must wait. */
export type Limiter = (key: string) => boolean;

/**
 * Creates a limiter.
 *
 * @example
 * ```ts
 * const take = createLimiter({ capacity: 30, perSecond: 2 });
 * take("127.0.0.1"); // true, 29 left
 * ```
 */
export function createLimiter(options: LimitOptions): Limiter {
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? 10_000;
  const buckets = new Map<string, { tokens: number; at: number }>();
  return (key) => {
    const time = now();
    const bucket = buckets.get(key) ?? { tokens: options.capacity, at: time };
    const tokens = Math.min(options.capacity, bucket.tokens + ((time - bucket.at) / 1000) * options.perSecond);
    // Deleting and setting again moves the key to the end, so the first key is always the least recently used.
    buckets.delete(key);
    if (buckets.size >= maxKeys) {
      const oldest = buckets.keys().next();
      if (oldest.done !== true) buckets.delete(oldest.value);
    }
    const allowed = tokens >= 1;
    buckets.set(key, { tokens: allowed ? tokens - 1 : tokens, at: time });
    return allowed;
  };
}
