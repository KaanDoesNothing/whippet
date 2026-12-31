/**
 * A session store in a `bun:sqlite` database.
 */
import type { Database } from "bun:sqlite";
import type { Session } from "../index";
import type { SessionStore } from "./types";

/**
 * Options of {@link sqliteSessionStore}.
 *
 * @example
 * ```ts
 * const options: SqliteSessionStoreOptions = { table: "sessions" };
 * ```
 */
export interface SqliteSessionStoreOptions {
  /** Table name; created if missing. Letters, digits and `_` only. Defaults to `whippet_sessions`. */
  readonly table?: string;
}

/**
 * A {@link SessionStore} in a `bun:sqlite` database, so sessions survive restarts and can be revoked: delete a
 * row to sign that session out at once. Creates its table if missing. Rows are keyed by the token's SHA-256
 * hash. Expired rows are never returned, and are deleted at most once a minute when a session is written; call
 * `cleanup()` to delete them now.
 *
 * @example
 * ```ts
 * import { Database } from "bun:sqlite";
 * import { sqliteSessionStore } from "whippet-lang/session";
 *
 * const db = new Database("app.sqlite");
 * new Elysia().use(whippet({ secret, session: { store: sqliteSessionStore(db), maxAge: "8h" } }));
 * ```
 */
export function sqliteSessionStore(
  db: Database,
  options: SqliteSessionStoreOptions = {},
): SessionStore & { cleanup(): void } {
  const table = options.table ?? "whippet_sessions";
  if (!/^[A-Za-z_]\w*$/.test(table)) {
    throw new Error(`sqliteSessionStore({ table }): ${JSON.stringify(table)} must be letters, digits and "_".`);
  }
  db.run(`CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, data TEXT NOT NULL, expires_at INTEGER NOT NULL)`);
  db.run(`CREATE INDEX IF NOT EXISTS ${table}_expires_at ON ${table} (expires_at)`);
  const select = db.query<{ data: string; expires_at: number }, [string, number]>(
    `SELECT data, expires_at FROM ${table} WHERE id = ? AND expires_at > ?`,
  );
  const upsert = db.query<null, [string, string, number]>(
    `INSERT INTO ${table} (id, data, expires_at) VALUES (?, ?, ?) ` +
      `ON CONFLICT (id) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at`,
  );
  const remove = db.query<null, [string]>(`DELETE FROM ${table} WHERE id = ?`);
  const expired = db.query<null, [number]>(`DELETE FROM ${table} WHERE expires_at <= ?`);
  let lastCleanup = 0;

  return {
    get(id) {
      const row = select.get(id, Date.now());
      // The column only ever holds JSON.stringify of a Session written by `set` below.
      return row && { data: JSON.parse(row.data) as Session, expiresAt: row.expires_at };
    },
    set(id, session) {
      const now = Date.now();
      if (now - lastCleanup >= 60_000) {
        lastCleanup = now;
        expired.run(now);
      }
      upsert.run(id, JSON.stringify(session.data), session.expiresAt);
    },
    delete(id) {
      remove.run(id);
    },
    cleanup() {
      lastCleanup = Date.now();
      expired.run(lastCleanup);
    },
  };
}
