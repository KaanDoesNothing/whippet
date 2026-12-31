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
  // Several processes share the file: wait for a writer instead of failing at once, and let readers run beside it.
  db.run("PRAGMA busy_timeout = 5000");
  if (own && options.path !== ":memory:") db.run("PRAGMA journal_mode = WAL");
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
  // Locks (decision 0702): one row per held lock, and one counter of fences for every lock.
  db.run(
    `CREATE TABLE IF NOT EXISTS ${table}_locks (name TEXT PRIMARY KEY, token TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
  );
  db.run(`CREATE TABLE IF NOT EXISTS ${table}_fence (id INTEGER PRIMARY KEY CHECK (id = 1), value INTEGER NOT NULL)`);
  const dropExpired = db.query<null, [number]>(`DELETE FROM ${table}_locks WHERE expires_at <= ?`);
  const take = db.query<null, [string, string, number]>(
    `INSERT INTO ${table}_locks (name, token, expires_at) VALUES (?, ?, ?) ON CONFLICT (name) DO NOTHING`,
  );
  const nextFence = db.query<{ value: number }, []>(
    `INSERT INTO ${table}_fence (id, value) VALUES (1, 1) ON CONFLICT (id) DO UPDATE SET value = value + 1 RETURNING value`,
  );
  const extend = db.query<null, [number, string, string, number]>(
    `UPDATE ${table}_locks SET expires_at = ? WHERE name = ? AND token = ? AND expires_at > ?`,
  );
  const giveUp = db.query<null, [string, string]>(`DELETE FROM ${table}_locks WHERE name = ? AND token = ?`);
  // `BEGIN IMMEDIATE` takes the write lock first, so two processes cannot both see the lock free.
  const acquire = db.transaction((key: string, token: string, now: number, ttl: number): number | null => {
    dropExpired.run(now);
    if (take.run(key, token, now + ttl).changes === 0) return null;
    return nextFence.get()?.value ?? 0;
  });
  // A fixed window in one statement: a finished window (or a value without expiry) starts again at 1.
  const count = db.query<{ value: string; expires_at: number }, [string, number, number]>(
    `INSERT INTO ${table} (key, value, expires_at) VALUES (?1, '1', ?2) ON CONFLICT (key) DO UPDATE SET ` +
      `value = CASE WHEN expires_at IS NULL OR expires_at <= ?3 THEN '1' ELSE CAST(CAST(value AS INTEGER) + 1 AS TEXT) END, ` +
      `expires_at = CASE WHEN expires_at IS NULL OR expires_at <= ?3 THEN ?2 ELSE expires_at END ` +
      `RETURNING value, expires_at`,
  );
  return {
    name: "sqlite",
    shared: options.path !== ":memory:",
    acquire(key, ttl) {
      const token = crypto.randomUUID();
      const fence = acquire.immediate(key, token, Date.now(), ttl);
      if (fence === null) return Promise.resolve(null);
      return Promise.resolve({
        fence,
        renew: (more: number) => {
          const now = Date.now();
          return Promise.resolve(extend.run(now + more, key, token, now).changes > 0);
        },
        release() {
          giveUp.run(key, token);
          return Promise.resolve();
        },
      });
    },
    increment(key, window) {
      const now = Date.now();
      const row = count.get(key, now + window, now);
      return Promise.resolve({ count: Number(row?.value ?? 1), resetAt: row?.expires_at ?? now + window });
    },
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
