/**
 * The cap on live uploads a visitor holds without sending the form (decision 0482). Each upload keeps a file under
 * `tmp/` until its form saves it or the sweep removes it; without a cap one visitor could fill the disk within the
 * sweep's window. Counted in this process, as `rateLimit` from `whippet-lang/auth` is.
 */

/**
 * Pending uploads by owner (the visitor's identity and address).
 *
 * @example
 * ```ts
 * const pending = pendingUploads(20);
 * if (!pending.take("guest 203.0.113.9", "tmp/a", now + 3600)) return tooMany();
 * pending.release("tmp/a"); // the form saved it
 * ```
 */
export interface PendingUploads {
  /** Records an upload until `expires` (seconds); `false` when the owner already holds the most allowed. */
  take(owner: string, key: string, expires: number): boolean;
  /** Forgets an upload whose file was saved. */
  release(key: string): void;
}

/**
 * Pending uploads with at most `max` per owner, or no cap when `max` is `false`. Expired entries are dropped on
 * the owner's next upload, so memory is bounded by the owners seen within a token's lifetime.
 *
 * @example
 * ```ts
 * const pending = pendingUploads(2);
 * pending.take("a", "tmp/1", Date.now() / 1000 + 60); // true
 * ```
 */
export function pendingUploads(max: number | false): PendingUploads {
  const byOwner = new Map<string, Map<string, number>>();
  const ownerOf = new Map<string, string>();
  const drop = (owner: string, key: string): void => {
    const keys = byOwner.get(owner);
    keys?.delete(key);
    if (keys?.size === 0) byOwner.delete(owner);
    ownerOf.delete(key);
  };
  return {
    take(owner, key, expires) {
      if (max === false) return true;
      const now = Date.now() / 1000;
      const keys = byOwner.get(owner) ?? new Map<string, number>();
      for (const [held, until] of keys) if (until <= now) drop(owner, held);
      if (keys.size >= max) return false;
      keys.set(key, expires);
      byOwner.set(owner, keys);
      ownerOf.set(key, owner);
      return true;
    },
    release(key) {
      const owner = ownerOf.get(key);
      if (owner !== undefined) drop(owner, key);
    },
  };
}
