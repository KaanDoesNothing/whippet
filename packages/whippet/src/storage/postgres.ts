/**
 * The Postgres driver (decision 0703): values in one table through Bun's built-in `Bun.SQL`, so it needs no
 * package. Shared by every process and machine that use the same database. Locks are Postgres advisory locks held
 * on a reserved connection, so a holder that dies frees its lock when its connection closes.
 */
import { SQL } from "bun";
import type { DriverLease, StorageDriver } from "./driver";

/**
 * Options of {@link postgresDriver}.
 *
 * @example
 * ```ts
 * const options: PostgresDriverOptions = { url: Bun.env.DATABASE_URL, table: "storage" };
 * ```
 */
export interface PostgresDriverOptions {
  /** Server address. Defaults to `DATABASE_URL`. */
  readonly url?: string;
  /** A client to use instead of opening one; it is not closed when the app stops. */
  readonly sql?: SQL;
  /** Table name; created if missing. Letters, digits and `_` only. Defaults to `whippet_storage`. */
  readonly table?: string;
}

interface Row {
  readonly value: string;
  readonly expires_at: string | number | null;
}

/**
 * The 64-bit advisory lock key of a lock name: the first 8 bytes of its SHA-256, as a signed number in text.
 *
 * @example
 * ```ts
 * advisoryKey("locks:report"); // "-3170925377432125530"
 * ```
 */
export function advisoryKey(name: string): string {
  const digest = new Bun.CryptoHasher("sha256").update(name).digest();
  return digest.readBigInt64BE(0).toString();
}

/**
 * A driver that keeps values in a Postgres table with an expiry column. Prefix queries compare `left(key, n)`,
 * so `%` and `_` in keys are not wildcards.
 *
 * @example
 * ```ts
 * import { createStorage, postgresDriver } from "whippet-lang/storage";
 * const store = createStorage({ "": postgresDriver({ url: Bun.env.DATABASE_URL }) });
 * ```
 */
export function postgresDriver(options: PostgresDriverOptions = {}): StorageDriver {
  const table = options.table ?? "whippet_storage";
  if (!/^[A-Za-z_]\w*$/.test(table)) {
    throw new TypeError(`whippet: storage: postgres table ${JSON.stringify(table)} must be letters, digits and "_".`);
  }
  const own = options.sql === undefined;
  const url = options.url ?? Bun.env.DATABASE_URL;
  if (options.sql === undefined && (url === undefined || url === "")) {
    throw new TypeError("whippet: storage: the postgres driver needs `url` or DATABASE_URL. Set one of them.");
  }
  const sql = options.sql ?? new SQL(url ?? "");
  // Created once, on first use, so building the config never waits for the database.
  let ready: Promise<void> | null = null;
  // Two processes creating the table at once make Postgres refuse one of them even with IF NOT EXISTS, so the
  // creation runs under a transaction-level advisory lock.
  const setup = (): Promise<void> =>
    (ready ??= sql.begin(async (tx) => {
      await tx.unsafe("SELECT pg_advisory_xact_lock($1::bigint)", [advisoryKey(`whippet:create:${table}`)]);
      await tx.unsafe(
        `CREATE TABLE IF NOT EXISTS ${table} (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at BIGINT)`,
      );
      await tx.unsafe(`CREATE SEQUENCE IF NOT EXISTS ${table}_fence`);
    }));
  const query = async <T>(text: string, params: readonly unknown[] = []): Promise<T[]> => {
    await setup();
    const rows: unknown = await sql.unsafe(text, [...params]);
    // `unsafe` resolves to an array of row objects shaped by the query's columns.
    return Array.isArray(rows) ? (rows as T[]) : [];
  };
  const live = "(expires_at IS NULL OR expires_at > $2)";
  return {
    name: "postgres",
    shared: true,
    async get(key) {
      const rows = await query<Row>(`SELECT value FROM ${table} WHERE key = $1 AND ${live}`, [key, Date.now()]);
      return rows[0]?.value ?? null;
    },
    async set(key, value, expiresAt) {
      await query(
        `INSERT INTO ${table} (key, value, expires_at) VALUES ($1, $2, $3) ` +
          `ON CONFLICT (key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at`,
        [key, value, expiresAt ?? null],
      );
    },
    async has(key) {
      return (await query(`SELECT 1 FROM ${table} WHERE key = $1 AND ${live}`, [key, Date.now()])).length > 0;
    },
    async remove(key) {
      await query(`DELETE FROM ${table} WHERE key = $1`, [key]);
    },
    async keys(prefix) {
      await query(`DELETE FROM ${table} WHERE expires_at IS NOT NULL AND expires_at <= $1`, [Date.now()]);
      const rows = await query<{ key: string }>(`SELECT key FROM ${table} WHERE left(key, $1) = $2`, [
        prefix.length,
        prefix,
      ]);
      return rows.map((row) => row.key);
    },
    async clear(prefix) {
      await query(`DELETE FROM ${table} WHERE left(key, $1) = $2`, [prefix.length, prefix]);
    },
    async acquire(key): Promise<DriverLease | null> {
      await setup();
      // A session-level advisory lock belongs to one connection, so the lock keeps its own until released.
      const connection = await sql.reserve();
      const lockKey = advisoryKey(key);
      try {
        const taken: unknown = await connection.unsafe("SELECT pg_try_advisory_lock($1::bigint) AS ok", [lockKey]);
        // One row with a boolean column, as the query names it.
        if ((taken as { ok: boolean }[])[0]?.ok !== true) {
          await connection.release();
          return null;
        }
        const fenced: unknown = await connection.unsafe(`SELECT nextval('${table}_fence') AS fence`);
        // One row; Postgres returns a bigint, which Bun gives as a string or number.
        const fence = Number((fenced as { fence: string | number }[])[0]?.fence ?? 0);
        let released = false;
        return {
          fence,
          // The connection holds the lock for as long as it lives; a renewal checks that it still does.
          async renew() {
            if (released) return false;
            try {
              await connection.unsafe("SELECT 1");
              return true;
            } catch {
              return false;
            }
          },
          async release() {
            if (released) return;
            released = true;
            try {
              await connection.unsafe("SELECT pg_advisory_unlock($1::bigint)", [lockKey]);
            } finally {
              await connection.release();
            }
          },
        };
      } catch (error) {
        await connection.release();
        throw error;
      }
    },
    async increment(key, window) {
      const now = Date.now();
      const rows = await query<Row>(
        `INSERT INTO ${table} AS t (key, value, expires_at) VALUES ($1, '1', $2) ON CONFLICT (key) DO UPDATE SET ` +
          `value = CASE WHEN t.expires_at IS NULL OR t.expires_at <= $3 THEN '1' ELSE (t.value::bigint + 1)::text END, ` +
          `expires_at = CASE WHEN t.expires_at IS NULL OR t.expires_at <= $3 THEN $2 ELSE t.expires_at END ` +
          `RETURNING value, expires_at`,
        [key, now + window, now],
      );
      const row = rows[0];
      return { count: Number(row?.value ?? 1), resetAt: Number(row?.expires_at ?? now + window) };
    },
    async close() {
      if (own) await sql.close();
    },
  };
}
