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
