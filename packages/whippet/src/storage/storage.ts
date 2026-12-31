/**
 * The storage layer (decision 0400): JSON values under `:`-separated keys, with an optional time to live, spread
 * over drivers mounted at key prefixes. `cache:pages:home` lives in the driver mounted at `cache` when there is
 * one, else in the driver at `""`.
 */
import { parseDuration, type DurationString } from "../session/duration";
import { normalizeKey, normalizePrefix, type StorageDriver } from "./driver";

/**
 * Options of {@link Storage.set}.
 *
 * @example
 * ```ts
 * await ctx.storage.set("visits", 1, { maxAge: "1h" });
 * ```
 */
export interface SetOptions {
  /** How long the value lives: seconds or a string such as `"15m"`. Forever when absent. */
  readonly maxAge?: number | DurationString;
}

/**
 * Key-value storage of JSON values: `ctx.storage` in routes and components, `storage()` from
 * `whippet-lang/storage` elsewhere.
 *
 * @example
 * ```ts
 * await ctx.storage.set("counter", 1);
 * const counter = (await ctx.storage.get<number>("counter")) ?? 0;
 * ```
 */
export interface Storage {
  /** The value at `key`, or `null` when there is none or it expired. The type parameter is not checked. */
  get<T = unknown>(key: string): Promise<T | null>;
  /** Stores a JSON value (objects, arrays, strings, numbers, booleans, `null`). */
  set(key: string, value: unknown, options?: SetOptions): Promise<void>;
  has(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
  /** Every key under `base` (all keys by default), relative to this storage, sorted. */
  keys(base?: string): Promise<string[]>;
  /** Removes every key under `base`; all keys of this storage by default. */
  clear(base?: string): Promise<void>;
  /** The same storage seen from `base`: `at("cache").get("x")` reads `cache:x`. */
  at(base: string): Storage;
}

/**
 * Storage with its drivers: what {@link createStorage} returns.
 *
 * @example
 * ```ts
 * const store: RootStorage = createStorage({ "": memoryDriver() });
 * await store.close();
 * ```
 */
export interface RootStorage extends Storage {
  /** The mount points, longest first, each with its driver's name. */
  readonly mounts: readonly { readonly base: string; readonly driver: string }[];
  /** Closes every driver: files, databases and connections. */
  close(): Promise<void>;
  /**
   * The driver that holds `key` and the key as that driver sees it. Locks and counters (decisions 0702 and 0705)
   * talk to the driver directly.
   */
  locate(key: string): { readonly driver: StorageDriver; readonly key: string };
}

interface Mount {
  /** `""` or a normalized prefix ending in `:`. */
  readonly prefix: string;
  readonly driver: StorageDriver;
}

function serialize(key: string, value: unknown): string {
  // JSON.stringify returns undefined for functions and symbols, whatever its type says.
  const text = value === undefined ? undefined : JSON.stringify(value);
  if (text === undefined) {
    throw new TypeError(
      `whippet: storage: the value of ${JSON.stringify(key)} is not JSON. Store objects, arrays, strings, ` +
        `numbers, booleans or null; use remove() to delete a key.`,
    );
  }
  return text;
}

function checkKey(key: string): string {
  const normalized = normalizeKey(key);
  if (normalized === "") throw new TypeError(`whippet: storage: ${JSON.stringify(key)} is not a key. Use "name".`);
  return normalized;
}

/**
 * Creates storage from drivers by mount point. The driver at `""` takes every key no other mount claims; when
 * there is none, a memory driver is not added for you, so a key outside every mount throws.
 *
 * @example
 * ```ts
 * import { createStorage, memoryDriver, fsDriver } from "whippet-lang/storage";
 *
 * const store = createStorage({ "": memoryDriver(), cache: fsDriver({ base: ".whippet/cache" }) });
 * await store.set("cache:greeting", { text: "hello" }, { maxAge: "10m" });
 * ```
 */
export function createStorage(drivers: Readonly<Record<string, StorageDriver>>): RootStorage {
  const mounts: Mount[] = Object.entries(drivers)
    .map(([base, driver]) => ({ prefix: normalizePrefix(base), driver }))
    .sort((a, b) => b.prefix.length - a.prefix.length);
  const owner = (key: string): Mount => {
    const mount = mounts.find((candidate) => key.startsWith(candidate.prefix));
    if (mount === undefined) {
      throw new Error(`whippet: storage: no driver is mounted for ${JSON.stringify(key)}. Mount one at "".`);
    }
    return mount;
  };
  const route = (key: string): { readonly mount: Mount; readonly rest: string } => {
    const mount = owner(key);
    return { mount, rest: key.slice(mount.prefix.length) };
  };
  // Every mount holding keys under `prefix`, with the prefix to ask its driver for.
  const covering = (prefix: string): { readonly mount: Mount; readonly ask: string }[] =>
    mounts.flatMap((mount) => {
      if (prefix.startsWith(mount.prefix)) return [{ mount, ask: prefix.slice(mount.prefix.length) }];
      if (mount.prefix.startsWith(prefix)) return [{ mount, ask: "" }];
      return [];
    });

  const view = (base: string): Storage => {
    const at = normalizePrefix(base);
    const full = (key: string): string => at + checkKey(key);
    const under = (sub: string | undefined): string => at + normalizePrefix(sub ?? "");
    return {
      async get<T>(key: string): Promise<T | null> {
        const { mount, rest } = route(full(key));
        const text = await mount.driver.get(rest);
        // Values are only written by `set` below, as JSON; the caller names the type it stored.
        return text === null ? null : (JSON.parse(text) as T);
      },
      async set(key, value, options = {}) {
        const { mount, rest } = route(full(key));
        const text = serialize(key, value);
        const expiresAt =
          options.maxAge === undefined
            ? undefined
            : Date.now() + parseDuration(options.maxAge, "storage.set({ maxAge })") * 1000;
        await mount.driver.set(rest, text, expiresAt);
      },
      has(key) {
        const { mount, rest } = route(full(key));
        return mount.driver.has(rest);
      },
      remove(key) {
        const { mount, rest } = route(full(key));
        return mount.driver.remove(rest);
      },
      async keys(sub) {
        const prefix = under(sub);
        const found: string[] = [];
        for (const { mount, ask } of covering(prefix)) {
          for (const key of await mount.driver.keys(ask)) {
            const absolute = mount.prefix + key;
            // A key left in a parent driver from before a mount was added is hidden by that mount.
            if (owner(absolute) === mount && absolute.startsWith(prefix)) found.push(absolute.slice(at.length));
          }
        }
        return found.sort();
      },
      async clear(sub) {
        for (const { mount, ask } of covering(under(sub))) await mount.driver.clear(ask);
      },
      at: (more) => view(at + normalizeKey(more)),
    };
  };
  return {
    ...view(""),
    mounts: mounts.map((mount) => ({ base: mount.prefix.replace(/:$/, ""), driver: mount.driver.name })),
    async close() {
      for (const mount of mounts) await mount.driver.close?.();
    },
    locate(key) {
      const { mount, rest } = route(checkKey(key));
      return { driver: mount.driver, key: rest };
    },
  };
}
