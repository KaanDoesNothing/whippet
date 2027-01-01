/**
 * `defineData` (decision 0550): the models bound to a database. `db.users` is a typed table; `db.transaction`,
 * `db.query` and the migration calls sit next to the tables. Nothing connects until the first query.
 */
import { defineDatabase, type AppDatabase, type MigrationStatus } from "../db/index";
import { MIGRATIONS_DIR } from "../db/migrations";
import { parseDuration, type DurationString } from "../session/duration";
import { checking, noteReplicated } from "./scope";
import { noteQuery } from "./checks";
import { postgresDriver, sqliteDriver, type Driver, type RawRow } from "./driver";
import { poolSettings, type PoolOptions } from "./pool";
import { replicatedDriver } from "./replicas";
import { dispatch, listen, type Listeners, type ModelChange, type ModelEvent, type ModelListener } from "./events";
import { postgresMigrator, type Migrator } from "./migrator";
import type { AnyModel, InsertOf, Relation, RowOf } from "./model";
import {
  columnOf,
  countRows,
  deleteRows,
  insertRows,
  selectRows,
  toWhere,
  updateRows,
  type OrderBy,
  type Page,
  type QueryContext,
  type QueryState,
  type Where,
} from "./query";
import { render, sql, type Dialect, type Fragment } from "./sql";
import { isAbsolute, resolve } from "node:path";
import { projectRoot } from "../db/root";

/**
 * Models by the name the app uses for them: `{ users, posts }` gives `db.users` and `db.posts`.
 *
 * @example
 * ```ts
 * const models: ModelMap = { users, posts };
 * ```
 */
export type ModelMap = Readonly<Record<string, AnyModel>>;

/** The model of `M` whose table is `Name`. */
type ModelNamed<M extends ModelMap, Name> = { [K in keyof M]: M[K]["name"] extends Name ? M[K] : never }[keyof M];

/** What `with(name)` adds to a row. */
type Related<M extends ModelMap, R> =
  R extends Relation<"hasMany", infer Target>
    ? RowOf<ModelNamed<M, Target>>[]
    : R extends Relation<"hasOne" | "belongsTo", infer Target>
      ? RowOf<ModelNamed<M, Target>> | null
      : never;

type Simplify<T> = { [K in keyof T]: T[K] } & {};

/** The relations of a model, added to its row by `with`. */
type With<M extends ModelMap, Mo extends AnyModel, N extends keyof Mo["relations"]> = {
  [P in N]: Related<M, Mo["relations"][P]>;
};

/** The primary key's type of a model. */
type KeyOf<Mo extends AnyModel> = RowOf<Mo>[Mo["primaryKey"] & keyof RowOf<Mo>];

/**
 * A chain of conditions on one model, made by `db.users.where(...)` and friends. Each call returns a new query;
 * nothing runs until `all`, `first`, `count`, `exists`, `paginate`, `update` or `delete`.
 *
 * @example
 * ```ts
 * const admins = await db.users.where({ role: "admin" }).orderBy("name").limit(10).all();
 * ```
 */
export interface Query<M extends ModelMap, Mo extends AnyModel, Extra = unknown> {
  /** Adds conditions, joined with `AND`: an object of columns, or a `sql` fragment for anything else. */
  where(conditions: Where<RowOf<Mo>> | Fragment): Query<M, Mo, Extra>;
  orderBy(column: keyof RowOf<Mo> & string, direction?: "asc" | "desc"): Query<M, Mo, Extra>;
  limit(count: number): Query<M, Mo, Extra>;
  offset(count: number): Query<M, Mo, Extra>;
  /** Loads relations with one query each for the whole result. */
  with<N extends keyof Mo["relations"] & string>(...names: N[]): Query<M, Mo, Extra & With<M, Mo, N>>;
  /** Includes soft-deleted rows. */
  withTrashed(): Query<M, Mo, Extra>;
  /** Only soft-deleted rows. */
  onlyTrashed(): Query<M, Mo, Extra>;
  all(): Promise<Simplify<RowOf<Mo> & Extra>[]>;
  first(): Promise<Simplify<RowOf<Mo> & Extra> | null>;
  count(): Promise<number>;
  exists(): Promise<boolean>;
  /** One page: `page` from 1 (clamped to the pages there are), `perPage` rows each (default 20). */
  paginate(page: number, perPage?: number): Promise<Page<Simplify<RowOf<Mo> & Extra>>>;
  /** Changes the matching rows and returns them. Needs a `where`. */
  update(patch: Partial<InsertOf<Mo>>): Promise<RowOf<Mo>[]>;
  /** Deletes the matching rows (soft-deletes on a model with `softDeletes`) and returns them. Needs a `where`. */
  delete(): Promise<RowOf<Mo>[]>;
  /** Deletes the matching rows for good, also on a soft-deleting model. */
  forceDelete(): Promise<RowOf<Mo>[]>;
  /** Clears `deletedAt` of the matching soft-deleted rows. */
  restore(): Promise<RowOf<Mo>[]>;
}

/**
 * Options of `db.users.all({...})`.
 *
 * @example
 * ```ts
 * await db.users.all({ where: { role: "admin" }, orderBy: { name: "asc" }, limit: 10 });
 * ```
 */
export interface AllOptions<Row> {
  readonly where?: Where<Row> | Fragment;
  readonly orderBy?: OrderBy<Row>;
  readonly limit?: number;
  readonly offset?: number;
}

/**
 * A model's table in a data object: `db.users`.
 *
 * @example
 * ```ts
 * const user = await db.users.insert({ email: "ada@example.com", name: "Ada" });
 * await db.users.update(user.id, { name: "Ada Lovelace" });
 * ```
 */
export interface Table<M extends ModelMap, Mo extends AnyModel> {
  readonly model: Mo;
  /** The row with this primary key, or `null` (also for a soft-deleted row). */
  find(id: KeyOf<Mo>): Promise<RowOf<Mo> | null>;
  where(conditions: Where<RowOf<Mo>> | Fragment): Query<M, Mo>;
  orderBy(column: keyof RowOf<Mo> & string, direction?: "asc" | "desc"): Query<M, Mo>;
  with<N extends keyof Mo["relations"] & string>(...names: N[]): Query<M, Mo, With<M, Mo, N>>;
  withTrashed(): Query<M, Mo>;
  onlyTrashed(): Query<M, Mo>;
  all(options?: AllOptions<RowOf<Mo>>): Promise<RowOf<Mo>[]>;
  first(): Promise<RowOf<Mo> | null>;
  count(): Promise<number>;
  paginate(page: number, perPage?: number): Promise<Page<RowOf<Mo>>>;
  /** Inserts one row and returns it as stored. */
  insert(values: InsertOf<Mo>): Promise<RowOf<Mo>>;
  /** Inserts several rows and returns them as stored. */
  insertMany(values: readonly InsertOf<Mo>[]): Promise<RowOf<Mo>[]>;
  /** Changes the row with this key; returns it, or `null` when there is none. */
  update(id: KeyOf<Mo>, patch: Partial<InsertOf<Mo>>): Promise<RowOf<Mo> | null>;
  /** Deletes the row with this key (soft-deletes it on a soft-deleting model); `true` when there was one. */
  delete(id: KeyOf<Mo>): Promise<boolean>;
  /** Runs after each committed write of this model. Returns a function that removes the listener. */
  on(event: ModelEvent, listener: ModelListener<RowOf<Mo>>): () => void;
}

/**
 * The calls next to the tables.
 *
 * @example
 * ```ts
 * await db.transaction(async (tx) => { await tx.users.insert({ email }); });
 * ```
 */
export interface DataCalls<M extends ModelMap> {
  readonly dialect: Dialect;
  readonly models: M;
  /**
   * The same tables and calls, always on the primary: for a read that must see a write made elsewhere (another
   * request, a job). Without replicas it is the same database as `db`.
   */
  readonly primary: Data<M>;
  /** Runs a parameterized query: every `${value}` is a parameter. Rows come back as the database sends them. */
  sql<Row = RawRow>(strings: TemplateStringsArray, ...values: readonly unknown[]): Promise<Row[]>;
  /** Runs a fragment made with `sql` from `whippet-lang/data`. */
  query<Row = RawRow>(fragment: Fragment): Promise<Row[]>;
  /** The table of a model, for code that receives the model (factories). */
  table<Mo extends AnyModel>(model: Mo): Table<M, Mo>;
  /**
   * Runs `fn` in a transaction: committed when it resolves, rolled back when it throws. Model events wait for the
   * commit and are dropped on a rollback. Nested calls are savepoints.
   */
  transaction<T>(fn: (tx: Data<M>) => Promise<T>): Promise<T>;
  /**
   * The same tables and calls, with every query stopped when `signal` aborts: pass `ctx.signal` so a page's slow
   * query ends when its visitor leaves (decision 0825). A stopped query rejects with the signal's reason. Postgres
   * cancels a running statement; SQLite checks before each statement, since it cannot interrupt one.
   */
  withSignal(signal: AbortSignal): Data<M>;
  /** Applies pending migrations; returns their ids. */
  migrate(): Promise<string[]>;
  /** Undoes the last `steps` applied migrations (default 1) with their down sections; returns their ids. */
  rollback(steps?: number): Promise<string[]>;
  status(): Promise<MigrationStatus[]>;
  /** Drops every table, then migrates. Development and tests only. */
  fresh(): Promise<string[]>;
  close(): Promise<void>;
  /** The migrations folder. */
  readonly migrations: string;
}

/**
 * A data object made by {@link defineData}: a {@link Table} per model, and the {@link DataCalls}.
 *
 * @example
 * ```ts
 * const db: Data<{ users: typeof users }> = defineData({ url: "sqlite://data/app.sqlite", models: { users } });
 * ```
 */
export type Data<M extends ModelMap> = { readonly [K in keyof M]: Table<M, M[K]> } & DataCalls<M>;

/**
 * Options of {@link defineData}: the models, and a database (`database` or `url`).
 *
 * @example
 * ```ts
 * const options: DataOptions<{ users: typeof users }> = { url: Bun.env.DATABASE_URL ?? "sqlite://app.sqlite", models: { users } };
 * ```
 */
export interface DataOptions<M extends ModelMap> {
  readonly models: M;
  /** A SQLite database made with `defineDatabase`; its migration settings apply. */
  readonly database?: AppDatabase;
  /** `postgres://...` (or `postgresql://`) for Postgres through `Bun.SQL`; `sqlite://<path>` for SQLite. */
  readonly url?: string;
  /** The migrations folder, for a `url`. Default `"app/db/migrations"`. */
  readonly migrations?: string;
  /** The project root paths are relative to. Default: the working directory. */
  readonly root?: string;
  /** Postgres only: the connection pool of the primary and of each replica (decision 0752). */
  readonly pool?: PoolOptions;
  /**
   * Postgres only: `postgres://` URLs of read replicas. Reads go to them in turn; writes, transactions and
   * migrations go to `url`, and so do a request's reads after it wrote (decision 0753).
   */
  readonly replicas?: readonly string[];
  /**
   * How far a replica may trail the primary. When set, each replica's lag is measured every 5 seconds and a replica
   * further behind is skipped until it catches up. Default: not measured.
   */
  readonly replicaLag?: number | DurationString;
}

/** Names the calls use, which a model key would hide. */
const RESERVED = new Set([
  "dialect",
  "models",
  "primary",
  "sql",
  "query",
  "table",
  "transaction",
  "withSignal",
  "migrate",
  "rollback",
  "status",
  "fresh",
  "close",
  "migrations",
  "then",
]);

const DATA = Symbol.for("whippet.data");

/**
 * Whether `value` is a data object made by {@link defineData}.
 *
 * @example
 * ```ts
 * isData(db); // true
 * ```
 */
export function isData(value: unknown): value is Data<ModelMap> {
  return typeof value === "object" && value !== null && DATA in value;
}

interface Source {
  readonly dialect: Dialect;
  /** Reads to replicas when there are any, everything else to the primary. */
  readonly driver: () => Driver;
  /** The primary only. */
  readonly primary: () => Driver;
  readonly migrator: () => Migrator;
  readonly migrations: string;
}

const POSTGRES = /^postgres(ql)?:\/\//;

/** A URL without its password, for messages. */
function redact(url: string): string {
  return url.replace(/\/\/([^:/@]*):[^@/]*@/, "//$1:***@");
}

/** The host of a URL, for the name of a replica in log lines. */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return redact(url);
  }
}

function source(options: DataOptions<ModelMap>): Source {
  // Like defineDatabase: the project the framework is loading, else the working directory (decision 0886).
  const root = options.root ?? projectRoot() ?? process.cwd();
  const url = options.url;
  if (options.database !== undefined && url !== undefined) {
    throw new TypeError("defineData: give a database or a url, not both.");
  }
  const replicas = options.replicas ?? [];
  if (url !== undefined && POSTGRES.test(url)) {
    const dir = options.migrations ?? MIGRATIONS_DIR;
    const migrations = isAbsolute(dir) ? dir : resolve(root, dir);
    const pool = poolSettings(options.pool, Bun.env);
    for (const replica of replicas) {
      if (!POSTGRES.test(replica)) {
        throw new TypeError(
          `whippet: defineData.replicas: ${redact(replica)} is not a postgres:// URL. Give each replica's URL.`,
        );
      }
    }
    const maxLag = options.replicaLag === undefined ? null : parseDuration(options.replicaLag, "defineData.replicaLag");
    if (replicas.length > 0) noteReplicated();
    let primary: Driver | null = null;
    let routed: Driver | null = null;
    const connectPrimary = () => (primary ??= postgresDriver(url, { pool, node: "primary" }));
    const names = replicas.map((replica, index) => `replica ${String(index + 1)} (${hostOf(replica)})`);
    const connect = () =>
      (routed ??=
        replicas.length === 0
          ? connectPrimary()
          : replicatedDriver(
              connectPrimary(),
              replicas.map((replica, index) => postgresDriver(replica, { pool, node: `replica ${String(index + 1)}` })),
              { maxLag, names },
            ));
    return {
      dialect: "postgres",
      driver: connect,
      primary: replicas.length === 0 ? connect : connectPrimary,
      // Migrations read their own table, so they always run on the primary.
      migrator: () => postgresMigrator(connectPrimary(), migrations),
      migrations,
    };
  }
  for (const [key, value] of [
    ["pool", options.pool],
    ["replicas", options.replicas],
    ["replicaLag", options.replicaLag],
  ] as const) {
    if (value !== undefined) {
      throw new TypeError(`whippet: defineData.${key}: applies to Postgres only. Use a postgres:// url, or remove it.`);
    }
  }
  let database = options.database;
  if (database === undefined) {
    if (!url?.startsWith("sqlite://")) {
      throw new TypeError(
        'defineData: give a database (defineDatabase) or a url ("postgres://..." or "sqlite://data/app.sqlite").',
      );
    }
    database = defineDatabase({
      path: url.slice("sqlite://".length),
      root,
      ...(options.migrations === undefined ? {} : { migrations: options.migrations }),
    });
  }
  const sqlite = database;
  let driver: Driver | null = null;
  const connect = () => (driver ??= sqliteDriver(sqlite));
  return {
    dialect: "sqlite",
    driver: connect,
    primary: connect,
    migrator: () => ({
      migrate: () => Promise.resolve(sqlite.migrate()),
      rollback: (steps) => Promise.resolve(sqlite.rollback(steps)),
      status: () => Promise.resolve(sqlite.status()),
      fresh: () => Promise.resolve(sqlite.fresh()),
    }),
    get migrations() {
      return sqlite.paths.migrations;
    },
  };
}

/**
 * Binds models to a database. Use one per app, in `app/db.ts`, as its default export: `whippet db` and `whippet
 * make:migration` load it from there.
 *
 * @example
 * ```ts
 * // app/db.ts
 * import { defineDatabase } from "whippet-lang/db";
 * import { defineData } from "whippet-lang/data";
 * import { posts, users } from "./models";
 *
 * export default defineData({ database: defineDatabase({ path: "data/app.sqlite" }), models: { users, posts } });
 *
 * // anywhere on the server
 * const user = await db.users.where({ email }).first();
 * ```
 */
export function defineData<const M extends ModelMap>(options: DataOptions<M>): Data<M> {
  const byName = new Map<string, AnyModel>();
  for (const [key, model] of Object.entries(options.models)) {
    if (RESERVED.has(key)) throw new TypeError(`defineData: a model cannot be called ${key}; it is a call of db.`);
    if (byName.has(model.name)) throw new TypeError(`defineData: two models use the table ${model.name}.`);
    byName.set(model.name, model);
  }
  for (const model of byName.values()) {
    for (const [key, relation] of Object.entries(model.relations)) {
      const target = byName.get(relation.target);
      if (target === undefined) {
        throw new TypeError(
          `defineData: ${model.name}.${key} points at ${relation.target}, which is not among the models.`,
        );
      }
      if (relation.kind !== "belongsTo") columnOf(target, relation.foreignKey, `relations.${key}`);
    }
  }
  const from = source(options);
  const listeners: Listeners = new Map();
  const model = (name: string): AnyModel => {
    const found = byName.get(name);
    if (found === undefined) throw new TypeError(`db: ${name} is not among the models of defineData.`);
    return found;
  };
  const publishes = (name: string) => byName.get(name)?.publish ?? true;
  const deliver = async (changes: readonly ModelChange[]) => {
    for (const change of changes) await dispatch(listeners, change, publishes(change.model));
  };
  // The root delivers at once; a transaction collects until it commits. `db.primary` is a data object of its own
  // over the primary when there are replicas; otherwise it is `db`.
  const root: Data<M> = build(options.models, from, model, listeners, from.driver, deliver, () => primary);
  const primary: Data<M> =
    from.primary === from.driver ? root : build(options.models, from, model, listeners, from.primary, deliver, null);
  return root;
}

/** A driver that hands `signal` to every statement, also inside its transactions (decision 0825). */
function signalled(driver: Driver, signal: AbortSignal): Driver {
  return {
    dialect: driver.dialect,
    all: (text, params) => driver.all(text, params, signal),
    exec: (text) => driver.exec(text),
    transaction: (fn) => driver.transaction((inner) => fn(signalled(inner, signal))),
    close: () => driver.close(),
  };
}

function build<M extends ModelMap>(
  models: M,
  from: Source,
  model: (name: string) => AnyModel,
  listeners: Listeners,
  driver: () => Driver,
  changed: (changes: readonly ModelChange[]) => Promise<void>,
  /** The data object on the primary, or `null` when this one is (a transaction, or `db.primary` itself). */
  primaryOf: (() => Data<M>) | null,
): Data<M> {
  const context: QueryContext = {
    get driver() {
      return driver();
    },
    model,
    models,
    changed: (change) => changed([change]),
  };
  const calls: Omit<DataCalls<M>, "primary"> & { readonly [DATA]: true } = {
    [DATA]: true,
    dialect: from.dialect,
    models,
    sql: <Row>(strings: TemplateStringsArray, ...values: readonly unknown[]) => run<Row>(sql(strings, ...values)),
    query: <Row>(fragment: Fragment) => run<Row>(fragment),
    table: <Mo extends AnyModel>(target: Mo) => table<M, Mo>(context, model(target.name) as Mo, listeners), // The map holds this exact model.
    withSignal: (signal: AbortSignal) =>
      build(
        models,
        from,
        model,
        listeners,
        () => signalled(driver(), signal),
        changed,
        primaryOf === null ? null : () => primaryOf().withSignal(signal),
      ),
    async transaction<T>(fn: (tx: Data<M>) => Promise<T>): Promise<T> {
      const pending: ModelChange[] = [];
      const result = await driver().transaction((inner) =>
        fn(
          build(
            models,
            from,
            model,
            listeners,
            () => inner,
            (changes) => {
              pending.push(...changes);
              return Promise.resolve();
            },
            null,
          ),
        ),
      );
      await changed(pending);
      return result;
    },
    migrate: () => from.migrator().migrate(),
    rollback: (steps = 1) => from.migrator().rollback(steps),
    status: () => from.migrator().status(),
    fresh: () => from.migrator().fresh(),
    close: () => driver().close(),
    get migrations() {
      return from.migrations;
    },
  };
  async function run<Row>(fragment: Fragment): Promise<Row[]> {
    const { text, params } = render(fragment, from.dialect);
    if (checking()) noteQuery(text, params, null);
    // Raw rows are what the caller says they are, as with `db.all<Row>` of whippet-lang/db.
    return (await driver().all(text, params)) as Row[];
  }
  const tables: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(models)) tables[key] = table(context, entry, listeners);
  // One object: the tables keyed as the app named them, next to the calls; the keys were checked not to collide.
  const data = Object.assign(tables, calls);
  Object.defineProperty(data, "primary", { enumerable: true, get: () => (primaryOf === null ? data : primaryOf()) });
  return Object.freeze(data) as unknown as Data<M>;
}

const FIRST: QueryState["order"] = [];
const DIRECTIONS = new Set<string>(["asc", "desc"]);

function initial(model: AnyModel): QueryState {
  return { model, where: [], order: FIRST, limit: null, offset: null, with: [], trashed: "without" };
}

const count = (value: number, call: string): number => {
  if (!Number.isInteger(value) || value < 0) throw new TypeError(`${call}: give a whole number of 0 or more.`);
  return value;
};

function query<M extends ModelMap, Mo extends AnyModel, Extra>(
  context: QueryContext,
  state: QueryState,
): Query<M, Mo, Extra> {
  const next = (change: Partial<QueryState>) => query<M, Mo, Extra>(context, { ...state, ...change });
  const name = state.model.name;
  // Rows are converted from the model's columns, so they have the model's row type (plus loaded relations).
  type Out = Simplify<RowOf<Mo> & Extra>;
  const all = async () => (await selectRows(context, state)) as Out[];
  return {
    where: (conditions) => next({ where: [...state.where, toWhere(context, state.model, conditions)] }),
    orderBy: (column, direction = "asc") => {
      columnOf(state.model, column, "orderBy");
      // Plain JavaScript callers are not held to the type.
      if (!DIRECTIONS.has(direction)) {
        throw new TypeError(`db.${name}.orderBy: the direction is "asc" or "desc".`);
      }
      return next({ order: [...state.order, [column, direction]] });
    },
    limit: (value) => next({ limit: count(value, `db.${name}.limit`) }),
    offset: (value) => next({ offset: count(value, `db.${name}.offset`) }),
    with: <N extends keyof Mo["relations"] & string>(...names: N[]) => {
      for (const relation of names) {
        if (state.model.relations[relation] === undefined) {
          throw new TypeError(`db.${name}.with: ${name} has no relation ${JSON.stringify(relation)}.`);
        }
      }
      return query<M, Mo, Extra & With<M, Mo, N>>(context, { ...state, with: [...state.with, ...names] });
    },
    withTrashed: () => next({ trashed: "with" }),
    onlyTrashed: () => next({ trashed: "only" }),
    all,
    first: async () => (await query<M, Mo, Extra>(context, { ...state, limit: 1 }).all())[0] ?? null,
    count: () => countRows(context, state),
    exists: async () => (await countRows(context, state)) > 0,
    async paginate(page, perPage = 20) {
      if (!Number.isInteger(perPage) || perPage < 1) {
        throw new TypeError(`db.${name}.paginate: perPage is a whole number of 1 or more.`);
      }
      const total = await countRows(context, state);
      const pages = Math.max(1, Math.ceil(total / perPage));
      const wanted = Number.isFinite(page) ? Math.trunc(page) : 1;
      const current = Math.min(Math.max(1, wanted), pages);
      const rows = await query<M, Mo, Extra>(context, {
        ...state,
        limit: perPage,
        offset: (current - 1) * perPage,
      }).all();
      return { rows, total, page: current, pages };
    },
    // Rows come from the model's columns; the casts below name that row type.
    update: async (patch) => await updateRows(context, state, patch),
    delete: async () => await deleteRows(context, state, false),
    forceDelete: async () => await deleteRows(context, state, true),
    restore: async () => {
      if (!state.model.softDeletes) throw new TypeError(`db.${name}.restore: ${name} does not use softDeletes.`);
      return await updateRows(context, { ...state, trashed: "only" }, { deletedAt: null });
    },
  };
}

function table<M extends ModelMap, Mo extends AnyModel>(
  context: QueryContext,
  model: Mo,
  listeners: Listeners,
): Table<M, Mo> {
  const start = () => query<M, Mo, unknown>(context, initial(model));
  // `{ [primaryKey]: id }` is a condition on the key column, which every row type has.
  const byKey = (id: unknown) => start().where({ [model.primaryKey]: id } as Where<RowOf<Mo>>);
  return {
    model,
    find: (id) => byKey(id).first(),
    where: (conditions) => start().where(conditions),
    orderBy: (column, direction) => start().orderBy(column, direction),
    with: (...names) => start().with(...names),
    withTrashed: () => start().withTrashed(),
    onlyTrashed: () => start().onlyTrashed(),
    all: (options = {}) => {
      let chain = start();
      if (options.where !== undefined) chain = chain.where(options.where);
      for (const [column, direction] of Object.entries(options.orderBy ?? {})) {
        // Keys of OrderBy are the row's columns; `orderBy` checks them against the model as well.
        chain = chain.orderBy(column, direction);
      }
      if (options.limit !== undefined) chain = chain.limit(options.limit);
      if (options.offset !== undefined) chain = chain.offset(options.offset);
      return chain.all();
    },
    first: () => start().first(),
    count: () => start().count(),
    paginate: (page, perPage) => start().paginate(page, perPage),
    // Inserted rows are converted from the model's columns.
    insert: async (values) => {
      const [row] = await insertRows(context, model, [values]);
      // One value in, one row out, converted from the model's columns.
      return row as RowOf<Mo>;
    },
    insertMany: async (values) => await insertRows(context, model, values),
    update: async (id, patch) => (await byKey(id).update(patch))[0] ?? null,
    delete: async (id) => (await byKey(id).delete()).length > 0,
    on: (event, listener) =>
      // Listeners of this table get its rows; the registry stores them by model name.
      listen(listeners, model.name, event, listener),
  };
}
