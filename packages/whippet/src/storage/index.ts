/**
 * `whippet-lang/storage` (decisions 0400 to 0408): key-value storage with mountable drivers, `cached()` for
 * functions and API handlers, `invalidate()`, and a session store on top of storage.
 *
 * @example
 * ```ts
 * import { cached, storage } from "whippet-lang/storage";
 *
 * await storage("data").set("greeting", "hello");
 * const getStats = cached(async () => computeStats(), { name: "stats", maxAge: "5m" });
 * ```
 */
export { storage } from "./registry";
export { createStorage, type RootStorage, type SetOptions, type Storage } from "./storage";
export type { StorageDriver } from "./driver";
export { memoryDriver, type MemoryDriverOptions } from "./memory";
export { fsDriver, type FsDriverOptions } from "./fs";
export { sqliteDriver, type SqliteDriverOptions } from "./sqlite";
export { redisDriver, type RedisDriverOptions, type RedisLike } from "./redis";
export type { StorageConfig, StorageMount } from "./config";
export { cached, invalidate, type Cached, type CachedOptions } from "./cached";
export { storageSessionStore } from "./session-store";
