/**
 * Drivers (decision 0552): the small interface the query builder needs from a database, with one implementation
 * over `whippet-lang/db` (SQLite through `bun:sqlite`) and one over `Bun.SQL` (Postgres). Both are asynchronous, so
 * code written against SQLite runs unchanged on Postgres.
 */
import { SQL, type TransactionSQL } from "bun";
import type { SQLQueryBindings } from "bun:sqlite";
import type { AppDatabase } from "../db/index";
import type { Dialect } from "./sql";
import { traceQuery } from "../telemetry/instrument";
import type { PoolSettings } from "./pool";
import { within } from "../server/cancel";

/**
 * One row as the database returned it.
 *
 * @example
 * ```ts
 * const row: RawRow = { id: 1, email: "ada@example.com" };
 * ```
 */
export type RawRow = Record<string, unknown>;

/**
 * What the data layer asks of a database.
 *
 * @example
 * ```ts
 * const rows = await driver.all('SELECT * FROM "users" WHERE "id" = ?', [1]);
 * ```
 */
export interface Driver {
  readonly dialect: Dialect;
  /**
   * Runs one statement with parameters and returns its rows (none for a statement without `RETURNING`). With a
   * `signal`, it rejects with the signal's reason once it aborts, and stops the statement where the database can
   * (decision 0825).
   */
  all(text: string, params: readonly unknown[], signal?: AbortSignal): Promise<RawRow[]>;
  /** Runs SQL without parameters, several statements allowed (migrations). */
  exec(text: string): Promise<void>;
  /** Runs `fn` in a transaction (a savepoint when already in one): committed when it resolves. */
  transaction<T>(fn: (driver: Driver) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Values `bun:sqlite` binds. `toDatabase` has turned booleans, dates and JSON into these already. */
function bindings(params: readonly unknown[]): SQLQueryBindings[] {
  return params.map((value) => {
    if (value === undefined) return null;
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "bigint" ||
      typeof value === "boolean" ||
      value instanceof Uint8Array
    ) {
      return value;
    }
    if (value instanceof Date) return value.toISOString();
    return JSON.stringify(value);
  });
}

/**
 * A driver over a `defineDatabase` SQLite database. `bun:sqlite` has one connection and synchronous calls, so an
 * open transaction holds a gate: queries from outside it wait until it ends instead of running inside it.
 *
 * @example
 * ```ts
 * const driver = sqliteDriver(defineDatabase({ path: "data/app.sqlite" }));
 * ```
 */
export function sqliteDriver(database: AppDatabase): Driver {
  let gate: Promise<void> = Promise.resolve();
  let savepoints = 0;

  const run = (text: string, params: readonly unknown[]): RawRow[] => {
    // Rows of bun:sqlite are plain objects keyed by column name.
    return database.sqlite.query(text).all(...bindings(params)) as RawRow[];
  };

  const scoped = (inside: boolean): Driver => ({
    dialect: "sqlite",
    async all(text, params, signal) {
      if (!inside) await (signal === undefined ? gate : within(signal, gate));
      // bun:sqlite runs a statement inside the call and cannot interrupt it, so the signal is checked before it
      // starts; one that started runs to its end (decision 0825).
      signal?.throwIfAborted();
      // A client span named by the statement's summary, never its text or values (decision 0728).
      return traceQuery("sqlite", text, () => Promise.resolve(run(text, params)));
    },
    async exec(text) {
      if (!inside) await gate;
      database.sqlite.run(text);
    },
    async transaction<T>(fn: (driver: Driver) => Promise<T>): Promise<T> {
      if (inside) {
        savepoints += 1;
        const name = `whippet_${savepoints.toString()}`;
        database.sqlite.run(`SAVEPOINT ${name}`);
        try {
          const result = await fn(scoped(true));
          database.sqlite.run(`RELEASE ${name}`);
          return result;
        } catch (error) {
          database.sqlite.run(`ROLLBACK TO ${name}`);
          database.sqlite.run(`RELEASE ${name}`);
          throw error;
        }
      }
      const before = gate;
      let open: () => void = () => undefined;
      gate = new Promise((resolve) => {
        open = resolve;
      });
      await before;
      database.sqlite.run("BEGIN IMMEDIATE");
      try {
        const result = await fn(scoped(true));
        database.sqlite.run("COMMIT");
        return result;
      } catch (error) {
        database.sqlite.run("ROLLBACK");
        throw error;
      } finally {
        open();
      }
    },
    async close() {
      await gate;
      database.close();
    },
  });
  return scoped(false);
}

/** Anything with `unsafe`, `savepoint`: the client, a transaction or a savepoint of `Bun.SQL`. */
type Client = SQL | TransactionSQL;

/**
 * Runs a `Bun.SQL` query that `signal` cancels: one not sent yet never runs, one the server runs is asked to stop
 * (decision 0825). Either way it rejects with the signal's reason, so callers see one kind of error for a stop.
 */
async function cancellable<T>(start: () => SQL.Query<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return start();
  // A query runs when awaited, so one made after this check never starts for an aborted signal.
  signal.throwIfAborted();
  const query = start();
  const stop = (): void => void query.cancel();
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await query;
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

/**
 * Options of {@link postgresDriver}.
 *
 * @example
 * ```ts
 * const options: PostgresDriverOptions = { pool: { max: 5, idleTimeout: 60, maxLifetime: 1800, connectionTimeout: 10 }, node: "primary" };
 * ```
 */
export interface PostgresDriverOptions {
  /** Pool settings for `Bun.SQL` (decision 0752); Bun's own defaults without them. */
  readonly pool?: PoolSettings;
  /** Which server this is, `primary` or `replica 1`, recorded on each query's span (decision 0753). */
  readonly node?: string;
}

/** The span attributes naming a server: its role, host and port; never the user or password. */
function nodeAttributes(url: string, node: string | undefined): Record<string, string | number> {
  if (node === undefined) return {};
  const attributes: Record<string, string | number> = { "whippet.db.node": node };
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "") attributes["server.address"] = parsed.hostname;
    if (parsed.port !== "") attributes["server.port"] = Number(parsed.port);
  } catch {
    // Bun.SQL reports a URL it cannot read when it connects; the span just has no address.
  }
  return attributes;
}

/**
 * A driver over `Bun.SQL` for Postgres. The pool hands each transaction its own connection.
 *
 * @example
 * ```ts
 * const driver = postgresDriver("postgres://app:secret@localhost:5432/app");
 * ```
 */
export function postgresDriver(url: string, options: PostgresDriverOptions = {}): Driver {
  const root = new SQL({ url, ...options.pool });
  const node = nodeAttributes(url, options.node);
  let savepoints = 0;
  const wrap = (client: Client, inside: TransactionSQL | null): Driver => ({
    dialect: "postgres",
    async all(text, params, signal) {
      const rows: unknown = await traceQuery(
        "postgres",
        text,
        () => cancellable(() => client.unsafe(text, [...params]), signal),
        node,
      );
      // `unsafe` resolves to the rows, an array of plain objects, with the result's metadata on it.
      return Array.isArray(rows) ? [...(rows as RawRow[])] : [];
    },
    async exec(text) {
      await client.unsafe(text);
    },
    async transaction<T>(fn: (driver: Driver) => Promise<T>): Promise<T> {
      if (inside !== null) {
        savepoints += 1;
        return inside.savepoint(`whippet_${savepoints.toString()}`, (sp: TransactionSQL) => fn(wrap(sp, sp))); // The callback's own result.
      }
      return root.begin((tx) => fn(wrap(tx, tx))); // As above.
    },
    async close() {
      await root.close();
    },
  });
  return wrap(root, null);
}
