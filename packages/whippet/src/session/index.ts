/**
 * `whippet-lang/session`: the server-side session stores and the types of the plugin's `session` option.
 * The default store, the encrypted cookie, needs no import: `session: { store: "cookie" }` or just `session: {}`.
 */

/**
 * The session stores that keep data on the server. See each function.
 *
 * @example
 * ```ts
 * import { sqliteStore } from "whippet-lang/session";
 *
 * whippet({ secret, session: { store: sqliteStore(db) } });
 * ```
 */
export { memoryStore } from "./memory";
export { sqliteStore, type SqliteStoreOptions } from "./sqlite";

/**
 * Types of the `session` option and of custom stores.
 *
 * @example
 * ```ts
 * import type { SessionStore } from "whippet-lang/session";
 *
 * const store: SessionStore = { get: () => null, set: () => undefined, delete: () => undefined };
 * ```
 */
export type { SessionHandle, SessionOptions, SessionStore, StoredSession } from "./types";
export type { DurationString } from "./duration";
