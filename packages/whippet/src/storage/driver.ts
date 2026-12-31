/**
 * The contract between the storage layer and its drivers (decision 0400). Drivers store strings under normalized
 * keys; JSON, key normalization and mounting live in the layer above, so a driver stays a few small functions.
 */

/**
 * A place where storage keeps its values: memory, files, SQLite, Redis or your own. Keys arrive normalized
 * (`"cache:pages:home"`); prefixes are `""` or end with `":"`. `expiresAt` is an epoch time in milliseconds after
 * which the value must read as missing.
 *
 * @example
 * ```ts
 * const map = new Map<string, string>();
 * const driver: StorageDriver = {
 *   name: "map",
 *   get: async (key) => map.get(key) ?? null,
 *   set: async (key, value) => void map.set(key, value),
 *   has: async (key) => map.has(key),
 *   remove: async (key) => void map.delete(key),
 *   keys: async (prefix) => [...map.keys()].filter((key) => key.startsWith(prefix)),
 *   clear: async (prefix) => { for (const key of map.keys()) if (key.startsWith(prefix)) map.delete(key); },
 * };
 * ```
 */
export interface StorageDriver {
  /** Shown in errors and logs, for example `"fs"`. */
  readonly name: string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiresAt?: number): Promise<void>;
  has(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
  /** Every live key that starts with `prefix`, in no particular order. */
  keys(prefix: string): Promise<string[]>;
  /** Removes every key that starts with `prefix`; `""` empties the driver. */
  clear(prefix: string): Promise<void>;
  /** Closes connections and files; called when the app stops. */
  close?(): void | Promise<void>;
  /**
   * Whether other processes see the same values (SQLite, Redis, Postgres), so locks and rate-limit counts kept
   * here are shared (decisions 0702 and 0705). Memory and custom drivers are private unless they say so.
   */
  readonly shared?: boolean;
  /**
   * Takes the lock `key` for `ttl` milliseconds, or resolves `null` when another holder has it (decision 0702).
   * Drivers without it cannot hold locks.
   */
  acquire?(key: string, ttl: number): Promise<DriverLease | null>;
  /**
   * Adds one to the counter `key` in a fixed window of `window` milliseconds that starts with the first count,
   * atomically, and resolves the new count and when the window ends (decision 0705).
   */
  increment?(key: string, window: number): Promise<WindowCount>;
}

/**
 * A lock held through a driver (decision 0702).
 *
 * @example
 * ```ts
 * const lease = await driver.acquire?.("locks:report", 30_000);
 * if (lease) await lease.release();
 * ```
 */
export interface DriverLease {
  /** Grows by one each time the lock is taken, so a stale holder's writes can be told apart (fencing). */
  readonly fence: number;
  /** Extends the lock to `ttl` ms from now; `false` when it was lost (it expired and someone else took it). */
  renew(ttl: number): Promise<boolean>;
  /** Gives the lock up, if this lease still holds it. */
  release(): Promise<void>;
}

/**
 * A counter of a fixed window (decision 0705).
 *
 * @example
 * ```ts
 * const { count, resetAt } = await driver.increment?.("ratelimit:login:abc", 60_000) ?? { count: 1, resetAt: 0 };
 * ```
 */
export interface WindowCount {
  readonly count: number;
  /** Epoch milliseconds when the window ends and the count starts again. */
  readonly resetAt: number;
}

/**
 * Normalizes a storage key: `/` and `\` become `:`, empty segments disappear, and leading and trailing `:` are
 * dropped. `"cache/pages//home"` and `":cache:pages:home:"` are the same key.
 *
 * @example
 * ```ts
 * normalizeKey("cache/pages//home"); // "cache:pages:home"
 * ```
 */
export function normalizeKey(key: string): string {
  return key
    .split(/[:/\\]+/)
    .filter((part) => part !== "")
    .join(":");
}

/**
 * A key prefix for drivers: the normalized base followed by `:`, or `""` for everything.
 *
 * @example
 * ```ts
 * normalizePrefix("cache/pages"); // "cache:pages:"
 * normalizePrefix(""); // ""
 * ```
 */
export function normalizePrefix(base: string): string {
  const key = normalizeKey(base);
  return key === "" ? "" : `${key}:`;
}

/**
 * Whether a value stored with `expiresAt` has expired at `now`.
 *
 * @example
 * ```ts
 * isExpired(Date.now() - 1); // true
 * isExpired(undefined); // false
 * ```
 */
export function isExpired(expiresAt: number | null | undefined, now: number = Date.now()): boolean {
  return expiresAt !== undefined && expiresAt !== null && expiresAt <= now;
}
