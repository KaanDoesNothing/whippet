/**
 * The SQLite driver (decision 0403): one table in a `bun:sqlite` database, so values survive restarts and every
 * process on one machine shares them.
 */
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { StorageDriver } from "./driver";

/**
 * Options of {@link sqliteDriver}.
 *
 * @example
 * ```ts
 * const options: SqliteDriverOptions = { path: ".whippet/storage.sqlite", table: "storage" };
 * ```
 */
export interface SqliteDriverOptions {
  /** The database file (created when missing), `":memory:"`, or an open `Database`. */
  readonly path: string | Database;
  /** Table name; created if missing. Letters, digits and `_` only. Defaults to `whippet_storage`. */
  readonly table?: string;
}

/**
 * A driver that keeps values in a SQLite table with an expiry column. Expired rows never read and are deleted
 * whenever keys are listed.
 *
 * @example
 * ```ts
 * import { createStorage, sqliteDriver } from "whippet-lang/storage";
 * const store = createStorage({ "": sqliteDriver({ path: "data/app.sqlite" }) });
 * ```
 */
export function sqliteDriver(options: SqliteDriverOptions): StorageDriver {
  const table = options.table ?? "whippet_storage";
  if (!/^[A-Za-z_]\w*$/.test(table)) {
    throw new TypeError(`whippet: storage: sqlite table ${JSON.stringify(table)} must be letters, digits and "_".`);
  }
  const own = typeof options.path === "string";
  const open = (path: string): Database => {
    if (path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true });
    return new Database(path, { create: true });
  };
  const db = typeof options.path === "string" ? open(options.path) : options.path;
  db.run(`CREATE TABLE IF NOT EXISTS ${table} (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER)`);
  const select = db.query<{ value: string }, [string, number]>(
    `SELECT value FROM ${table} WHERE key = ? AND (expires_at IS NULL OR expires_at > ?)`,
  );
  const upsert = db.query<null, [string, string, number | null]>(
    `INSERT INTO ${table} (key, value, expires_at) VALUES (?, ?, ?) ` +
      `ON CONFLICT (key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at`,
  );
  const remove = db.query<null, [string]>(`DELETE FROM ${table} WHERE key = ?`);
  // `substr` rather than LIKE, so `%` and `_` in keys are not wildcards.
  const list = db.query<{ key: string }, [number, string]>(`SELECT key FROM ${table} WHERE substr(key, 1, ?) = ?`);
  const clear = db.query<null, [number, string]>(`DELETE FROM ${table} WHERE substr(key, 1, ?) = ?`);
  const expired = db.query<null, [number]>(`DELETE FROM ${table} WHERE expires_at IS NOT NULL AND expires_at <= ?`);
  return {
    name: "sqlite",
    get: (key) => Promise.resolve(select.get(key, Date.now())?.value ?? null),
    set(key, value, expiresAt) {
      upsert.run(key, value, expiresAt ?? null);
      return Promise.resolve();
    },
    has: (key) => Promise.resolve(select.get(key, Date.now()) !== null),
    remove(key) {
      remove.run(key);
      return Promise.resolve();
    },
    keys(prefix) {
      expired.run(Date.now());
      return Promise.resolve(list.all(prefix.length, prefix).map((row) => row.key));
    },
    clear(prefix) {
      clear.run(prefix.length, prefix);
      return Promise.resolve();
    },
    close() {
      // A database passed in belongs to the app, which closes it itself.
      if (own) db.close();
    },
  };
}
