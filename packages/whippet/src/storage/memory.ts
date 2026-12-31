/**
 * The memory driver (decision 0401): a `Map` in this process, the default for every mount. Lost on restart and
 * not shared between processes; bounded, so a flood of distinct keys (query strings on a cached page) cannot
 * exhaust memory.
 */
import { isExpired, type StorageDriver } from "./driver";

/**
 * Options of {@link memoryDriver}.
 *
 * @example
 * ```ts
 * const options: MemoryDriverOptions = { max: 500 };
 * ```
 */
export interface MemoryDriverOptions {
  /** The most entries kept; the least recently used one goes first when it is reached. Defaults to 10,000. */
  readonly max?: number;
}

interface Entry {
  readonly value: string;
  readonly expiresAt: number | undefined;
}

/** Entries the memory driver keeps unless `max` says otherwise. */
export const DEFAULT_MEMORY_MAX = 10_000;

/**
 * A driver that keeps values in memory, evicting the least recently used entry beyond `max`.
 *
 * @example
 * ```ts
 * import { createStorage, memoryDriver } from "whippet-lang/storage";
 * const store = createStorage({ "": memoryDriver({ max: 100 }) });
 * ```
 */
export function memoryDriver(options: MemoryDriverOptions = {}): StorageDriver {
  const max = options.max ?? DEFAULT_MEMORY_MAX;
  if (!Number.isSafeInteger(max) || max < 1) {
    throw new TypeError(`whippet: storage: memory driver max ${String(max)} must be a positive whole number.`);
  }
  // A Map iterates in insertion order; re-inserting on read makes the first key the least recently used.
  const entries = new Map<string, Entry>();
  const live = (key: string): Entry | undefined => {
    const entry = entries.get(key);
    if (entry === undefined) return undefined;
    if (isExpired(entry.expiresAt)) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  };
  const matching = (prefix: string): string[] => [...entries.keys()].filter((key) => key.startsWith(prefix));
  return {
    name: "memory",
    get(key) {
      const entry = live(key);
      if (entry === undefined) return Promise.resolve(null);
      entries.delete(key);
      entries.set(key, entry);
      return Promise.resolve(entry.value);
    },
    set(key, value, expiresAt) {
      entries.delete(key);
      entries.set(key, { value, expiresAt });
      while (entries.size > max) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
      return Promise.resolve();
    },
    has: (key) => Promise.resolve(live(key) !== undefined),
    remove(key) {
      entries.delete(key);
      return Promise.resolve();
    },
    keys: (prefix) => Promise.resolve(matching(prefix).filter((key) => live(key) !== undefined)),
    clear(prefix) {
      for (const key of matching(prefix)) entries.delete(key);
      return Promise.resolve();
    },
  };
}
