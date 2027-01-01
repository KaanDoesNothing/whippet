/**
 * `whippet-lang/session`: the server-side session stores and the types of the plugin's `session` option.
 * The default store, the encrypted cookie, needs no import: `session: { store: "cookie" }` or just `session: {}`.
 */

/**
 * The session stores that keep data on the server. See each function.
 *
 * @example
 * ```ts
 * import { sqliteSessionStore } from "whippet-lang/session";
 *
 * whippet({ secret, session: { store: sqliteSessionStore(db) } });
 * ```
 */
export { memorySessionStore } from "./memory";
export { sqliteSessionStore, type SqliteSessionStoreOptions } from "./sqlite";
export { postgresSessionStore, type PostgresDatabase, type PostgresSessionStoreOptions, type SqlTag } from "./postgres";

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
