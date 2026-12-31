/**
 * An in-process session store for tests and single-process development.
 */
import type { SessionStore, StoredSession } from "./types";

/**
 * A {@link SessionStore} with its sessions in a `Map`. Sessions are lost on restart and not shared between
 * processes, so use it for tests and development, and `sqliteSessionStore` or your own store in production. Expired
 * sessions are dropped when read, and swept at most once a minute when a session is written.
 *
 * @example
 * ```ts
 * new Elysia().use(whippet({ secret, session: { store: memorySessionStore() } }));
 * ```
 */
export function memorySessionStore(): SessionStore & { readonly size: number } {
  const sessions = new Map<string, StoredSession>();
  let lastSweep = 0;

  const sweep = (now: number) => {
    if (now - lastSweep < 60_000) return;
    lastSweep = now;
    for (const [id, session] of sessions) if (session.expiresAt <= now) sessions.delete(id);
  };

  return {
    get size() {
      return sessions.size;
    },
    get(id) {
      const session = sessions.get(id);
      if (session && session.expiresAt <= Date.now()) {
        sessions.delete(id);
        return null;
      }
      // A copy, so changing the returned data cannot change the stored session.
      return session && structuredClone(session);
    },
    set(id, session) {
      sweep(Date.now());
      sessions.set(id, structuredClone(session));
    },
    delete(id) {
      sessions.delete(id);
    },
  };
}
