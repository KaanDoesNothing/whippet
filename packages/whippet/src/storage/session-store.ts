/**
 * Sessions kept in storage (decision 0408): any driver (SQLite, Redis, files) can hold server-side sessions.
 */
import type { Session } from "../index";
import type { SessionStore, StoredSession } from "../session/types";
import type { Storage } from "./storage";

/**
 * A {@link SessionStore} over storage: each session under its id, expiring with the session itself. Pass a
 * storage seen from its own base, so sessions do not mix with other keys.
 *
 * @example
 * ```ts
 * // whippet.config.ts
 * import { defineConfig } from "whippet-lang/config";
 * import { storage, storageSessionStore } from "whippet-lang/storage";
 *
 * export default defineConfig({
 *   secret: Bun.env.WHIPPET_SECRET ?? "",
 *   storage: { sessions: { driver: "redis", url: Bun.env.REDIS_URL } },
 *   session: { store: storageSessionStore(() => storage("sessions")) },
 * });
 * ```
 */
export function storageSessionStore(store: Storage | (() => Storage)): SessionStore {
  // A function, so the config can name the app's storage before the plugin has created it.
  const current = typeof store === "function" ? store : () => store;
  return {
    async get(id) {
      const found = await current().get<{ readonly data: Session; readonly expiresAt: number }>(id);
      return found === null || found.expiresAt <= Date.now() ? null : found;
    },
    async set(id, session: StoredSession) {
      const maxAge = Math.max(1, Math.ceil((session.expiresAt - Date.now()) / 1000));
      await current().set(id, { data: session.data, expiresAt: session.expiresAt }, { maxAge });
    },
    async delete(id) {
      await current().remove(id);
    },
  };
}
