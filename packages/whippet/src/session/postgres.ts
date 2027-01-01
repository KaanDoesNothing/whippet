/**
 * A session store in Postgres (decision 0896), through the app's `defineData` object, so sessions are shared by
 * every process and machine that uses the database. The table is created on first use, like the SQLite store's.
 */
import { ident, isIdentifier, param } from "../data/sql";
import type { Session } from "../index";
import type { SessionStore } from "./types";

/**
 * A parameterised query: each `${value}` is bound, never spliced into the text. `db.sql` of `defineData`.
 *
 * @example
 * ```ts
 * const rows = await db.sql`SELECT 1 AS one`;
 * ```
 */
export type SqlTag = <Row = Record<string, unknown>>(
  strings: TemplateStringsArray,
  ...values: readonly unknown[]
) => Promise<Row[]>;

/**
 * What the Postgres stores need of a database: a `defineData({ url: "postgres://..." })` object.
 *
 * @example
 * ```ts
 * const database: PostgresDatabase = defineData({ url: Bun.env.DATABASE_URL ?? "", models });
 * ```
 */
export interface PostgresDatabase {
  readonly dialect: "sqlite" | "postgres";
  readonly sql: SqlTag;
  transaction<T>(fn: (tx: { readonly sql: SqlTag }) => Promise<T>): Promise<T>;
  /** The same database on the primary server, when the data object has read replicas. */
  readonly primary?: PostgresDatabase;
}

/**
 * Checks that `db` is a Postgres data object, for the store named `store`, and answers it on the primary: a session
 * or an account read right after it was written must never come from a replica that lags.
 *
 * @example
 * ```ts
 * const primary = postgresOnly(db, "postgresSessionStore(db)");
 * ```
 */
export function postgresOnly(db: PostgresDatabase, store: string): PostgresDatabase {
  // Checked at run time too: JavaScript callers and `whippet.config.ts` mistakes reach here untyped.
  const given: unknown = db;
  if (typeof given !== "object" || given === null || db.dialect !== "postgres" || typeof db.sql !== "function") {
    throw new TypeError(
      `${store}: db must be a defineData({ url: "postgres://..." }) object. For SQLite, use the sqlite store.`,
    );
  }
  return db.primary ?? db;
}

/**
 * Runs `create` once per store, in a transaction that holds an advisory lock: processes starting together would
 * otherwise race on `CREATE TABLE IF NOT EXISTS`, which Postgres does not make safe. A failure is tried again on
 * the next call.
 *
 * @example
 * ```ts
 * const ready = createOnce(db, "whippet_sessions", (sql) => sql`CREATE TABLE IF NOT EXISTS ...`);
 * await ready();
 * ```
 */
export function createOnce(
  db: PostgresDatabase,
  lock: string,
  create: (sql: SqlTag) => Promise<unknown>,
): () => Promise<void> {
  let done: Promise<void> | null = null;
  return () =>
    (done ??= db
      .transaction(async (tx) => {
        await tx.sql`SELECT pg_advisory_xact_lock(hashtext(${lock}))::text AS locked`;
        await create(tx.sql);
      })
      .catch((error: unknown) => {
        done = null;
        throw error;
      }));
}

/**
 * A number from a Postgres `bigint` column, which Bun answers as a string or a bigint.
 *
 * @example
 * ```ts
 * int8("1767225600000"); // 1767225600000
 * ```
 */
export function int8(value: unknown): number {
  return typeof value === "number" ? value : Number(value);
}

/**
 * A value from a `jsonb` column: Bun parses it, but one that holds a JSON string comes back as that string.
 *
 * @example
 * ```ts
 * json('{"a":1}'); // { a: 1 }
 * ```
 */
export function json(value: unknown): unknown {
  return typeof value === "string" ? (JSON.parse(value) as unknown) : value;
}

/**
 * Options of {@link postgresSessionStore}.
 *
 * @example
 * ```ts
 * const options: PostgresSessionStoreOptions = { table: "sessions" };
 * ```
 */
export interface PostgresSessionStoreOptions {
  /** Table name; created if missing. Letters, digits and `_`, at most 50. Defaults to `whippet_sessions`. */
  readonly table?: string;
}

interface SessionRow {
  readonly data: unknown;
  readonly expires_at: unknown;
}

/**
 * A {@link SessionStore} in Postgres: pass the app's `defineData` object. Sessions survive restarts, every process
 * shares them, and deleting a row signs that session out at once. Creates its table on first use. Rows are keyed
 * by the token's SHA-256 hash. Expired rows are never returned, and are deleted at most once a minute when a
 * session is written; call `cleanup()` to delete them now.
 *
 * @example
 * ```ts
 * import { postgresSessionStore } from "whippet-lang/session";
 * import db from "./app/db"; // defineData({ url: Bun.env.DATABASE_URL, models })
 *
 * export default defineConfig({ session: { store: postgresSessionStore(db), maxAge: "8h" } });
 * ```
 */
export function postgresSessionStore(
  database: PostgresDatabase,
  options: PostgresSessionStoreOptions = {},
): SessionStore & { cleanup(): Promise<void> } {
  const db = postgresOnly(database, "postgresSessionStore(db)");
  const name = options.table ?? "whippet_sessions";
  if (!isIdentifier(name) || name.length > 50) {
    throw new Error(`postgresSessionStore({ table }): ${JSON.stringify(name)} must be letters, digits and "_".`);
  }
  const table = ident(name);
  const ready = createOnce(db, name, async (sql) => {
    await sql`CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, data JSONB NOT NULL, expires_at BIGINT NOT NULL)`;
    await sql`CREATE INDEX IF NOT EXISTS ${ident(`${name}_expires_at`)} ON ${table} (expires_at)`;
  });
  let lastCleanup = 0;
  const expired = async (now: number) => {
    await db.sql`DELETE FROM ${table} WHERE expires_at <= ${now}`;
  };

  return {
    async get(id) {
      await ready();
      const [row] =
        await db.sql<SessionRow>`SELECT data, expires_at FROM ${table} WHERE id = ${id} AND expires_at > ${Date.now()}`;
      // The column only ever holds a Session written by `set` below.
      return row && { data: json(row.data) as Session, expiresAt: int8(row.expires_at) };
    },
    async set(id, session) {
      await ready();
      const now = Date.now();
      if (now - lastCleanup >= 60_000) {
        lastCleanup = now;
        await expired(now);
      }
      await db.sql`INSERT INTO ${table} (id, data, expires_at)
        VALUES (${id}, ${param(JSON.stringify(session.data), "jsonb")}, ${session.expiresAt})
        ON CONFLICT (id) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at`;
    },
    async delete(id) {
      await ready();
      await db.sql`DELETE FROM ${table} WHERE id = ${id}`;
    },
    async cleanup() {
      await ready();
      lastCleanup = Date.now();
      await expired(lastCleanup);
    },
  };
}
