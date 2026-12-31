/**
 * The memory driver (decision 0401): a `Map` in this process, the default for every mount. Lost on restart and
 * not shared between processes; bounded, so a flood of distinct keys (query strings on a cached page) cannot
 * exhaust memory.
 */
import { isExpired, type StorageDriver, type WindowCount } from "./driver";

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
 * Fixed-window counts in this process (decision 0705): the memory driver's `increment`, and what rate limits use
 * when the storage is not shared.
 *
 * @example
 * ```ts
 * const count = windowCounts();
 * count("login:203.0.113.7", 60_000).count; // 1
 * ```
 */
export function windowCounts(): (key: string, window: number) => WindowCount {
  const counts = new Map<string, { count: number; resetAt: number }>();
  let nextSweep = 0;
  return (key, window) => {
    const now = Date.now();
    if (now >= nextSweep) {
      // Finished windows are dropped once per window, so memory is bounded by the keys of one window.
      nextSweep = now + window;
      for (const [name, entry] of counts) if (entry.resetAt <= now) counts.delete(name);
    }
    let entry = counts.get(key);
    if (entry === undefined || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + window };
      counts.set(key, entry);
    }
    entry.count += 1;
    return { count: entry.count, resetAt: entry.resetAt };
  };
}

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
  // Locks and counters live outside the LRU entries, so a flood of cached pages cannot evict a held lock.
  const locks = new Map<string, { token: symbol; until: number }>();
  // One counter for every lock: fences only need to grow per lock, and per-key counters would pile up.
  let fences = 0;
  const count = windowCounts();
  const holds = (key: string, token: symbol): boolean => {
    const held = locks.get(key);
    return held?.token === token && held.until > Date.now();
  };
  return {
    name: "memory",
    acquire(key, ttl) {
      const now = Date.now();
      // Locks of one-off names (a scheduled run) expire unreleased; drop them before they pile up.
      if (locks.size > 100) for (const [name, lock] of locks) if (lock.until <= now) locks.delete(name);
      const held = locks.get(key);
      if (held !== undefined && held.until > now) return Promise.resolve(null);
      const token = Symbol(key);
      fences += 1;
      const fence = fences;
      locks.set(key, { token, until: now + ttl });
      return Promise.resolve({
        fence,
        renew(more: number) {
          if (!holds(key, token)) return Promise.resolve(false);
          locks.set(key, { token, until: Date.now() + more });
          return Promise.resolve(true);
        },
        release() {
          if (locks.get(key)?.token === token) locks.delete(key);
          return Promise.resolve();
        },
      });
    },
    increment: (key, window) => Promise.resolve(count(key, window)),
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
