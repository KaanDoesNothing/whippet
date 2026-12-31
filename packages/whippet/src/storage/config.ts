/**
 * The `storage` option of `whippet.config.ts` (decision 0405): a driver per mount point, built at startup.
 */
import { resolve } from "node:path";
import type { StorageDriver } from "./driver";
import { fsDriver } from "./fs";
import { memoryDriver } from "./memory";
import { postgresDriver } from "./postgres";
import { redisDriver } from "./redis";
import { sqliteDriver } from "./sqlite";
import { createStorage, type RootStorage } from "./storage";

/**
 * One mount of the `storage` option: a built-in driver by name with its options, or a driver object.
 *
 * @example
 * ```ts
 * const cache: StorageMount = { driver: "fs", base: ".whippet/cache" };
 * ```
 */
export type StorageMount =
  | { readonly driver: "memory"; readonly max?: number }
  | { readonly driver: "fs"; readonly base: string }
  | { readonly driver: "sqlite"; readonly path: string; readonly table?: string }
  | { readonly driver: "redis"; readonly url?: string; readonly base?: string }
  | { readonly driver: "postgres"; readonly url?: string; readonly table?: string }
  | StorageDriver;

/**
 * The `storage` option: mounts by key prefix. `""` is the default mount (memory when absent). Paths are relative
 * to the project root.
 *
 * @example
 * ```ts
 * const storage: StorageConfig = {
 *   cache: { driver: "fs", base: ".whippet/cache" },
 *   data: { driver: "sqlite", path: ".whippet/data.sqlite" },
 * };
 * ```
 */
export type StorageConfig = Readonly<Record<string, StorageMount>>;

function isDriver(mount: StorageMount): mount is StorageDriver {
  return typeof Reflect.get(mount, "get") === "function";
}

function fail(base: string, problem: string): never {
  throw new TypeError(`whippet: storage.${base === "" ? '""' : base}: ${problem}`);
}

function driverOf(base: string, mount: unknown, root: string): StorageDriver {
  if (typeof mount !== "object" || mount === null) {
    return fail(base, 'must be an object such as { driver: "memory" }. Name a driver or pass a driver object.');
  }
  // Checked to be an object; each branch below checks the fields it reads.
  const value = mount as StorageMount;
  if (isDriver(value)) return value;
  const string = (key: string, required: boolean): string | undefined => {
    const field: unknown = Reflect.get(value, key);
    if (field === undefined && !required) return undefined;
    if (typeof field !== "string" || field === "") return fail(base, `\`${key}\` must be a non-empty string.`);
    return field;
  };
  switch (value.driver) {
    case "memory":
      return value.max === undefined ? memoryDriver() : memoryDriver({ max: value.max });
    case "fs":
      return fsDriver({ base: resolve(root, string("base", true) ?? "") });
    case "sqlite": {
      const path = string("path", true) ?? "";
      const table = string("table", false);
      const file = path === ":memory:" ? path : resolve(root, path);
      return sqliteDriver(table === undefined ? { path: file } : { path: file, table });
    }
    case "redis": {
      const url = string("url", false);
      const prefix = string("base", false);
      return redisDriver({ ...(url === undefined ? {} : { url }), ...(prefix === undefined ? {} : { base: prefix }) });
    }
    case "postgres": {
      const url = string("url", false);
      const table = string("table", false);
      return postgresDriver({ ...(url === undefined ? {} : { url }), ...(table === undefined ? {} : { table }) });
    }
    default:
      return fail(
        base,
        `unknown driver ${JSON.stringify(Reflect.get(value, "driver"))}. ` +
          `Use "memory", "fs", "sqlite", "redis" or "postgres".`,
      );
  }
}

/**
 * Builds the app's storage from the `storage` option, with a memory driver at `""` unless the option mounts one.
 * Throws at startup for an unknown driver or a missing field.
 *
 * @example
 * ```ts
 * const store = storageFromConfig({ cache: { driver: "fs", base: ".whippet/cache" } }, "/srv/app");
 * ```
 */
export function storageFromConfig(config: StorageConfig | undefined, root: string): RootStorage {
  if (config !== undefined && (typeof config !== "object" || Array.isArray(config))) {
    throw new TypeError(
      'whippet: storage: must be an object of mounts. Write storage: { cache: { driver: "fs", base: ".whippet/cache" } }.',
    );
  }
  const drivers: Record<string, StorageDriver> = {};
  for (const [base, mount] of Object.entries(config ?? {})) drivers[base] = driverOf(base, mount, root);
  if (!Object.keys(drivers).some((base) => base.replace(/[:/\\]/g, "") === "")) drivers[""] = memoryDriver();
  return createStorage(drivers);
}
