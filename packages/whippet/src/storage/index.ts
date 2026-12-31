/**
 * `whippet-lang/storage` (decisions 0400 to 0408): key-value storage with mountable drivers, `cached()` for
 * functions and API handlers, `invalidate()`, a session store on top of storage, and `lock()` across processes
 * (decisions 0701 to 0703).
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
export type { DriverLease, StorageDriver, WindowCount } from "./driver";
export { memoryDriver, type MemoryDriverOptions } from "./memory";
export { fsDriver, type FsDriverOptions } from "./fs";
export { sqliteDriver, type SqliteDriverOptions } from "./sqlite";
export { redisDriver, type RedisDriverOptions, type RedisLike } from "./redis";
export { postgresDriver, type PostgresDriverOptions } from "./postgres";
export { lock, type LockHold, type LockOptions, type LockResult } from "./lock";
export type { StorageConfig, StorageMount } from "./config";
export { cached, invalidate, type Cached, type CachedOptions } from "./cached";
export { storageSessionStore } from "./session-store";
