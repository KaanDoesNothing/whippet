/**
 * `whippet-lang/db`: a thin helper over `bun:sqlite` (decision 0457). It opens the database on first use, applies
 * migrations from `app/db/migrations` (at startup in development, by `whippet db migrate` in production), and
 * offers four typed calls and transactions. It is not an ORM: you write SQL.
 *
 * @example
 * ```ts
 * // app/db.ts
 * import { defineDatabase } from "whippet-lang/db";
 * export default defineDatabase({ path: "data/app.sqlite" });
 *
 * // anywhere on the server
 * import db from "./db";
 * const notes = db.all<{ id: number; text: string }>("SELECT id, text FROM notes WHERE user_id = ?", userId);
 * ```
 */
import { Database, type SQLQueryBindings } from "bun:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fresh, migrate, migrationStatus, MIGRATIONS_DIR, rollback, type MigrationStatus } from "./migrations";
import { projectRoot } from "./root";

export type { MigrationModule, MigrationStatus } from "./migrations";

/**
 * Options of {@link defineDatabase}. Paths are relative to the project root (the working directory).
 *
 * @example
 * ```ts
 * const options: DatabaseOptions = { path: "data/app.sqlite", migrations: "app/db/migrations", migrate: "auto" };
 * ```
 */
export interface DatabaseOptions {
  /** The database file, or `":memory:"`. Its directory is created when missing. */
  readonly path: string;
  /** The migrations directory. Default `"app/db/migrations"`. */
  readonly migrations?: string;
  /**
   * When pending migrations run: `"auto"` on first use outside production (the default), `"always"` on first use,
   * `"manual"` only through `whippet db migrate` or `db.migrate()`. Production should migrate explicitly, once,
   * before the new version starts serving.
   */
  readonly migrate?: "auto" | "always" | "manual";
  /** The project root the paths are relative to. Default: the project the app runs from, else the working directory. */
  readonly root?: string;
}

/**
 * Parameters of a query: positional values, or one object of named ones (`$id` in the SQL, `{ id: 1 }` here: the database opens in strict mode).
 *
 * @example
 * ```ts
 * const params: Params = [{ id: 1 }];
 * ```
 */
export type Params = SQLQueryBindings[];

/**
 * A database made by {@link defineDatabase}.
 *
 * @example
 * ```ts
 * const user = db.get<User>("SELECT * FROM users WHERE id = ?", id);
 * ```
 */
export interface AppDatabase {
  /** The `bun:sqlite` database, opened (and migrated, see `migrate`) on first use. */
  readonly sqlite: Database;
  /** Every row. `Row` is what you say it is: SQLite does not check it. */
  all<Row>(sql: string, ...params: Params): Row[];
  /** The first row, or `null`. */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names the row, as with bun:sqlite.
  get<Row>(sql: string, ...params: Params): Row | null;
  /** Runs a statement and returns how many rows changed and the last inserted id. */
  run(sql: string, ...params: Params): { readonly changes: number; readonly lastInsertRowid: number | bigint };
  /** Runs `fn` in a transaction: committed when it returns, rolled back when it throws. Nests as savepoints. */
  transaction<T>(fn: () => T): T;
  /** Applies pending migrations; returns their ids. */
  migrate(): string[];
  /** Undoes the last `steps` migrations (default 1) with their down parts; returns their ids (decision 0554). */
  rollback(steps?: number): string[];
  /** Drops every table, then applies every migration. Development and tests only. */
  fresh(): string[];
  /** Every migration's state. */
  status(): MigrationStatus[];
  /** Closes the database; the next call opens it again. */
  close(): void;
  /** The resolved file and migrations directory, for the CLI. */
  readonly paths: { readonly database: string; readonly migrations: string };
}

/**
 * Describes the app's SQLite database. Nothing is opened until the first query, so importing it costs nothing and
 * `whippet db` can load it without touching the file.
 *
 * Outside production the first query applies pending migrations, so a fresh checkout works with `whippet dev`
 * alone. In production run `whippet db migrate` once before the new version starts.
 *
 * @example
 * ```ts
 * export default defineDatabase({ path: "data/app.sqlite", migrations: "app/db/migrations" });
 * ```
 */
export function defineDatabase(options: DatabaseOptions): AppDatabase {
  // Without `root`, the project the framework is loading, else the working directory (decision 0876).
  const root = options.root ?? projectRoot() ?? process.cwd();
  const at = (path: string) => (isAbsolute(path) ? path : resolve(root, path));
  const database = options.path === ":memory:" ? ":memory:" : at(options.path);
  const migrationsOption = options.migrations ?? MIGRATIONS_DIR;
  // Resolved on first use: a built app names its folder when it starts, after the bundle imported this module.
  let migrationsPath: string | null = null;
  const migrations = (): string =>
    (migrationsPath ??= builtMigrations(migrationsOption, options.root) ?? at(migrationsOption));
  const mode = options.migrate ?? "auto";
  let open: Database | null = null;

  // `rollback` and `fresh` open without migrating: applying pending migrations first would undo the wrong one.
  const connect = (automatic = true): Database => {
    if (open !== null) return open;
    if (database !== ":memory:") mkdirSync(dirname(database), { recursive: true });
    const db = new Database(database, { create: true, strict: true });
    // WAL lets readers work while one request writes; foreign keys are off by default in SQLite.
    db.run("PRAGMA journal_mode = WAL");
    db.run("PRAGMA foreign_keys = ON");
    db.run("PRAGMA busy_timeout = 5000");
    open = db;
    const production = Bun.env.NODE_ENV === "production";
    if (automatic && (mode === "always" || (mode === "auto" && !production))) migrate(db, migrations());
    return db;
  };

  return Object.freeze({
    get sqlite() {
      return connect();
    },
    all: <Row>(sql: string, ...params: Params) =>
      connect()
        .query(sql)
        .all(...params) as Row[],
    get: <Row>(sql: string, ...params: Params) =>
      (connect()
        .query(sql)
        .get(...params) as Row | null) ?? null,
    run: (sql: string, ...params: Params) =>
      connect()
        .query(sql)
        .run(...params),
    transaction: <T>(fn: () => T): T => connect().transaction(fn)(),
    migrate: () => migrate(connect(), migrations()),
    rollback: (steps?: number) => rollback(connect(false), migrations(), steps),
    fresh: () => fresh(connect(false), migrations()),
    status: () => migrationStatus(connect(), migrations()),
    close: () => {
      open?.close();
      open = null;
    },
    paths: {
      database,
      get migrations() {
        return migrations();
      },
    },
  });
}

/**
 * In the output of `whippet build` (or its executable), the copy of a relative migrations folder the build made
 * next to the bundle (decision 0483); `null` elsewhere, or when the app named its own root or the copy is missing.
 * `serveBuilt` sets `WHIPPET_BUILT_ROOT` to the output folder.
 */
function builtMigrations(dir: string, root: string | undefined): string | null {
  const built = Bun.env.WHIPPET_BUILT_ROOT;
  if (root !== undefined || isAbsolute(dir) || built === undefined || built === "") return null;
  const copy = resolve(built, dir);
  return existsSync(copy) ? copy : null;
}
