/**
 * Schema snapshots and generated migrations (decision 0554). `whippet make:migration` turns the models into a
 * snapshot, compares it with the one saved next to the migrations, and writes the SQL that gets from one to the
 * other, with a down part that gets back. The SQL is plain and meant to be read before it is applied.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DOWN_MARKER, REBUILD_MARKER } from "../db/migrations";
import { sqlCheck, sqlDefault, sqlType } from "./columns";
import type { AnyModel } from "./model";
import { quote, type Dialect } from "./sql";

/**
 * A column in a snapshot, as SQL.
 *
 * @example
 * ```ts
 * const column: SnapshotColumn = { type: "TEXT", nullable: false, default: null, check: null };
 * ```
 */
export interface SnapshotColumn {
  readonly type: string;
  readonly nullable: boolean;
  readonly default: string | null;
  readonly check: string | null;
}

/**
 * An index in a snapshot.
 *
 * @example
 * ```ts
 * const index: SnapshotIndex = { name: "users_email_unique", columns: ["email"], unique: true };
 * ```
 */
export interface SnapshotIndex {
  readonly name: string;
  readonly columns: readonly string[];
  readonly unique: boolean;
}

/**
 * A foreign key in a snapshot, from a `belongsTo` relation.
 *
 * @example
 * ```ts
 * const key: SnapshotForeignKey = { name: "posts_userId_fkey", column: "userId", table: "users", references: "id", onDelete: "cascade" };
 * ```
 */
export interface SnapshotForeignKey {
  readonly name: string;
  readonly column: string;
  readonly table: string;
  readonly references: string;
  readonly onDelete: string | null;
}

/**
 * A table in a snapshot.
 *
 * @example
 * ```ts
 * snapshot.tables.users?.primaryKey; // "id"
 * ```
 */
export interface SnapshotTable {
  readonly columns: Readonly<Record<string, SnapshotColumn>>;
  readonly primaryKey: string;
  /** The database generates the key (an integer key). */
  readonly generated: boolean;
  readonly indexes: readonly SnapshotIndex[];
  readonly foreignKeys: readonly SnapshotForeignKey[];
}

/**
 * The tables the models describe, as `app/db/migrations/.snapshot.json` stores them.
 *
 * @example
 * ```ts
 * const empty: Snapshot = { version: 1, dialect: "sqlite", tables: {} };
 * ```
 */
export interface Snapshot {
  readonly version: 1;
  readonly dialect: Dialect;
  readonly tables: Readonly<Record<string, SnapshotTable>>;
}

/** Whether parsed JSON has a snapshot's shape; the tables inside are trusted, as writeSnapshot wrote them. */
function isSnapshot(value: unknown): value is Snapshot {
  if (typeof value !== "object" || value === null) return false;
  const tables: unknown = Reflect.get(value, "tables");
  return Reflect.get(value, "version") === 1 && typeof tables === "object" && tables !== null;
}

/** The snapshot's file name in the migrations folder; the runner skips names starting with a dot. */
export const SNAPSHOT_FILE = ".snapshot.json";

/**
 * The snapshot of some models in `dialect`.
 *
 * @example
 * ```ts
 * snapshotOf([users, posts], "sqlite").tables.posts?.foreignKeys; // [{ column: "userId", table: "users", ... }]
 * ```
 */
export function snapshotOf(models: readonly AnyModel[], dialect: Dialect): Snapshot {
  const byName = new Map(models.map((model) => [model.name, model]));
  const tables: Record<string, SnapshotTable> = {};
  for (const model of [...models].sort((a, b) => a.name.localeCompare(b.name))) {
    const columns: Record<string, SnapshotColumn> = {};
    for (const column of model.columns) {
      const check = sqlCheck(column);
      columns[column.name] = {
        type: sqlType(column, dialect),
        nullable: column.nullable,
        default: sqlDefault(column, dialect),
        check: check === null ? null : `CONSTRAINT ${quote(`${model.name}_${column.name}_check`)} CHECK (${check})`,
      };
    }
    const foreignKeys: SnapshotForeignKey[] = [];
    const indexes: SnapshotIndex[] = model.indexes.map((index) => ({
      name: index.name ?? `${model.name}_${index.columns.join("_")}_${index.unique === true ? "unique" : "index"}`,
      columns: [...index.columns],
      unique: index.unique === true,
    }));
    for (const relation of Object.values(model.relations)) {
      if (relation.kind !== "belongsTo") continue;
      const target = byName.get(relation.target);
      if (target === undefined) {
        throw new TypeError(
          `make:migration: ${model.name} belongs to ${relation.target}, which is not among the models.`,
        );
      }
      const column = relation.foreignKey;
      foreignKeys.push({
        name: `${model.name}_${column}_fkey`,
        column,
        table: target.name,
        references: target.primaryKey,
        onDelete: relation.onDelete ?? null,
      });
      // Loading a relation looks rows up by this column, so it gets an index unless one already leads with it.
      if (!indexes.some((index) => index.columns[0] === column)) {
        indexes.push({ name: `${model.name}_${column}_index`, columns: [column], unique: false });
      }
    }
    const key = model.columns.find((column) => column.name === model.primaryKey);
    tables[model.name] = {
      columns,
      primaryKey: model.primaryKey,
      generated: key?.kind === "integer",
      indexes,
      foreignKeys,
    };
  }
  return { version: 1, dialect, tables };
}

/**
 * The saved snapshot of a migrations folder, or an empty one.
 *
 * @example
 * ```ts
 * readSnapshot("app/db/migrations", "sqlite").tables; // {}
 * ```
 */
export function readSnapshot(dir: string, dialect: Dialect): Snapshot {
  const path = join(dir, SNAPSHOT_FILE);
  if (!existsSync(path)) return { version: 1, dialect, tables: {} };
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isSnapshot(parsed)) {
    throw new Error(`whippet make:migration: ${path} is not a snapshot Whippet wrote. Delete it to start over.`);
  }
  if (parsed.dialect !== dialect) {
    throw new Error(
      `whippet make:migration: the snapshot is for ${parsed.dialect} and the database is ${dialect}. ` +
        `Migrations are written for one database; start a new folder to switch.`,
    );
  }
  return parsed;
}

/**
 * Saves a snapshot next to the migrations.
 *
 * @example
 * ```ts
 * writeSnapshot("app/db/migrations", snapshotOf(models, "sqlite"));
 * ```
 */
export function writeSnapshot(dir: string, snapshot: Snapshot): void {
  writeFileSync(join(dir, SNAPSHOT_FILE), `${JSON.stringify(snapshot, null, 2)}\n`);
}

function columnSql(name: string, column: SnapshotColumn, table: SnapshotTable, dialect: Dialect): string {
  let text = `${quote(name)} ${column.type}`;
  if (name === table.primaryKey) {
    if (table.generated && dialect === "postgres") text += " GENERATED BY DEFAULT AS IDENTITY";
    text += " PRIMARY KEY";
    // SQLite lets a non-integer primary key hold NULL unless it says otherwise.
    if (!table.generated) text += " NOT NULL";
  } else if (!column.nullable) text += " NOT NULL";
  if (column.default !== null) text += ` DEFAULT ${column.default}`;
  if (column.check !== null) text += ` ${column.check}`;
  return text;
}

function foreignKeySql(key: SnapshotForeignKey): string {
  const onDelete = key.onDelete === null ? "" : ` ON DELETE ${key.onDelete.toUpperCase()}`;
  return `CONSTRAINT ${quote(key.name)} FOREIGN KEY (${quote(key.column)}) REFERENCES ${quote(key.table)} (${quote(key.references)})${onDelete}`;
}

const indexSql = (table: string, index: SnapshotIndex) =>
  `CREATE ${index.unique ? "UNIQUE " : ""}INDEX ${quote(index.name)} ON ${quote(table)} (${index.columns.map(quote).join(", ")});`;

function createTable(name: string, table: SnapshotTable, dialect: Dialect, as = name): string[] {
  const lines = [
    ...Object.entries(table.columns).map(([column, spec]) => columnSql(column, spec, table, dialect)),
    ...table.foreignKeys.map(foreignKeySql),
  ];
  return [`CREATE TABLE ${quote(as)} (\n  ${lines.join(",\n  ")}\n);`];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Tables in an order where each comes after the tables it points at. */
function ordered(tables: Readonly<Record<string, SnapshotTable>>, names: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const key of tables[name]?.foreignKeys ?? []) if (names.includes(key.table)) visit(key.table);
    out.push(name);
  };
  for (const name of [...names].sort()) visit(name);
  return out;
}

/**
 * What a diff produced: statements (and `-- review:` comments), a summary per change, and whether a SQLite table is
 * rebuilt.
 *
 * @example
 * ```ts
 * const change: SchemaChange = diffSnapshots(before, after);
 * change.summary; // ["create table posts", "add column users.bio"]
 * ```
 */
export interface SchemaChange {
  readonly statements: readonly string[];
  readonly summary: readonly string[];
  readonly rebuild: boolean;
}

/**
 * The statements that turn the `from` schema into the `to` schema.
 *
 * @example
 * ```ts
 * diffSnapshots(readSnapshot(dir, "sqlite"), snapshotOf(models, "sqlite")).statements;
 * ```
 */
export function diffSnapshots(from: Snapshot, to: Snapshot): SchemaChange {
  const dialect = to.dialect;
  const statements: string[] = [];
  const summary: string[] = [];
  let rebuild = false;
  const added = Object.keys(to.tables).filter((name) => from.tables[name] === undefined);
  const dropped = Object.keys(from.tables).filter((name) => to.tables[name] === undefined);
  for (const name of ordered(to.tables, added)) {
    const table = to.tables[name];
    if (table === undefined) continue;
    summary.push(`create table ${name}`);
    statements.push(...createTable(name, table, dialect), ...table.indexes.map((index) => indexSql(name, index)));
  }
  for (const name of Object.keys(to.tables).sort()) {
    const before = from.tables[name];
    const after = to.tables[name];
    if (before === undefined || after === undefined || same(before, after)) continue;
    const change = dialect === "sqlite" ? alterSqlite(name, before, after) : alterPostgres(name, before, after);
    rebuild ||= change.rebuild;
    statements.push(...change.statements);
    summary.push(...change.summary);
  }
  for (const name of ordered(from.tables, dropped).reverse()) {
    summary.push(`drop table ${name}`);
    statements.push(`-- review: dropping ${name} deletes its rows.`, `DROP TABLE ${quote(name)};`);
  }
  return { statements, summary, rebuild };
}

/** Indexes to drop and to create between two versions of a table. */
function indexChanges(name: string, before: SnapshotTable, after: SnapshotTable) {
  const kept = (index: SnapshotIndex, list: readonly SnapshotIndex[]) => list.some((other) => same(other, index));
  return {
    drop: before.indexes
      .filter((index) => !kept(index, after.indexes))
      .map((index) => `DROP INDEX ${quote(index.name)};`),
    create: after.indexes.filter((index) => !kept(index, before.indexes)).map((index) => indexSql(name, index)),
  };
}

function addColumnNotes(name: string, column: string, spec: SnapshotColumn): string[] {
  return !spec.nullable && spec.default === null
    ? [`-- review: ${name}.${column} is NOT NULL without a default; rows already in ${name} need a value.`]
    : [];
}

function renameNote(name: string, removed: readonly string[], added: readonly string[]): string[] {
  return removed.length > 0 && added.length > 0
    ? [
        `-- review: ${name} loses ${removed.join(", ")} and gains ${added.join(", ")}; for a rename, use RENAME COLUMN instead.`,
      ]
    : [];
}

/**
 * SQLite changes a table in place only by adding columns; anything else rebuilds it: a new table, the rows copied,
 * the old table dropped and the new one renamed, as SQLite's documentation describes.
 */
function alterSqlite(name: string, before: SnapshotTable, after: SnapshotTable): SchemaChange {
  const removed = Object.keys(before.columns).filter((column) => after.columns[column] === undefined);
  const added = Object.keys(after.columns).filter((column) => before.columns[column] === undefined);
  const changed = Object.keys(after.columns).filter(
    (column) => before.columns[column] !== undefined && !same(before.columns[column], after.columns[column]),
  );
  const structural =
    removed.length > 0 ||
    changed.length > 0 ||
    before.primaryKey !== after.primaryKey ||
    before.generated !== after.generated ||
    !same(before.foreignKeys, after.foreignKeys);
  const summary = [
    ...added.map((column) => `add column ${name}.${column}`),
    ...removed.map((column) => `drop column ${name}.${column}`),
    ...changed.map((column) => `change column ${name}.${column}`),
  ];
  if (!structural) {
    const indexes = indexChanges(name, before, after);
    if (indexes.drop.length + indexes.create.length > 0) summary.push(`change indexes of ${name}`);
    const statements = [
      ...indexes.drop,
      ...added.flatMap((column) => {
        const spec = after.columns[column];
        if (spec === undefined) return [];
        return [
          ...addColumnNotes(name, column, spec),
          `ALTER TABLE ${quote(name)} ADD COLUMN ${columnSql(column, spec, after, "sqlite")};`,
        ];
      }),
      ...indexes.create,
    ];
    return { statements, summary, rebuild: false };
  }
  if (!same(before.foreignKeys, after.foreignKeys)) summary.push(`change foreign keys of ${name}`);
  const temporary = `_whippet_new_${name}`;
  const common = Object.keys(after.columns)
    .filter((column) => before.columns[column] !== undefined)
    .map(quote)
    .join(", ");
  const statements = [
    `-- ${name} is rebuilt: SQLite cannot change or drop a column in place.`,
    ...renameNote(name, removed, added),
    ...added.flatMap((column) => {
      const spec = after.columns[column];
      return spec === undefined ? [] : addColumnNotes(name, column, spec);
    }),
    ...createTable(name, after, "sqlite", temporary),
    `INSERT INTO ${quote(temporary)} (${common}) SELECT ${common} FROM ${quote(name)};`,
    `DROP TABLE ${quote(name)};`,
    `ALTER TABLE ${quote(temporary)} RENAME TO ${quote(name)};`,
    ...after.indexes.map((index) => indexSql(name, index)),
  ];
  return { statements, summary, rebuild: true };
}

function alterPostgres(name: string, before: SnapshotTable, after: SnapshotTable): SchemaChange {
  const table = quote(name);
  const statements: string[] = [];
  const summary: string[] = [];
  const removed = Object.keys(before.columns).filter((column) => after.columns[column] === undefined);
  const added = Object.keys(after.columns).filter((column) => before.columns[column] === undefined);
  const keyNames = (list: readonly SnapshotForeignKey[]) => list.map((key) => JSON.stringify(key));
  const droppedKeys = before.foreignKeys.filter((key) => !keyNames(after.foreignKeys).includes(JSON.stringify(key)));
  const addedKeys = after.foreignKeys.filter((key) => !keyNames(before.foreignKeys).includes(JSON.stringify(key)));
  const indexes = indexChanges(name, before, after);
  statements.push(...renameNote(name, removed, added));
  for (const key of droppedKeys) statements.push(`ALTER TABLE ${table} DROP CONSTRAINT ${quote(key.name)};`);
  statements.push(...indexes.drop);
  for (const column of removed) {
    summary.push(`drop column ${name}.${column}`);
    statements.push(`ALTER TABLE ${table} DROP COLUMN ${quote(column)};`);
  }
  for (const column of added) {
    const spec = after.columns[column];
    if (spec === undefined) continue;
    summary.push(`add column ${name}.${column}`);
    statements.push(
      ...addColumnNotes(name, column, spec),
      `ALTER TABLE ${table} ADD COLUMN ${columnSql(column, spec, after, "postgres")};`,
    );
  }
  for (const [column, spec] of Object.entries(after.columns)) {
    const old = before.columns[column];
    if (old === undefined || same(old, spec)) continue;
    summary.push(`change column ${name}.${column}`);
    const target = `ALTER TABLE ${table} ALTER COLUMN ${quote(column)}`;
    if (old.type !== spec.type) statements.push(`${target} TYPE ${spec.type} USING ${quote(column)}::${spec.type};`);
    if (old.nullable !== spec.nullable && column !== after.primaryKey) {
      statements.push(`${target} ${spec.nullable ? "DROP" : "SET"} NOT NULL;`);
    }
    if (old.default !== spec.default) {
      statements.push(spec.default === null ? `${target} DROP DEFAULT;` : `${target} SET DEFAULT ${spec.default};`);
    }
    if (old.check !== spec.check) {
      statements.push(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${quote(`${name}_${column}_check`)};`);
      if (spec.check !== null) statements.push(`ALTER TABLE ${table} ADD ${spec.check};`);
    }
  }
  if (before.primaryKey !== after.primaryKey || before.generated !== after.generated) {
    summary.push(`change primary key of ${name}`);
    statements.push(
      `-- review: the primary key of ${name} changed from ${before.primaryKey} to ${after.primaryKey}.`,
      `ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${quote(`${name}_pkey`)};`,
      `ALTER TABLE ${table} ADD PRIMARY KEY (${quote(after.primaryKey)});`,
    );
  }
  for (const key of addedKeys) statements.push(`ALTER TABLE ${table} ADD ${foreignKeySql(key)};`);
  if (droppedKeys.length + addedKeys.length > 0) summary.push(`change foreign keys of ${name}`);
  statements.push(...indexes.create);
  if (indexes.drop.length + indexes.create.length > 0) summary.push(`change indexes of ${name}`);
  return { statements, summary, rebuild: false };
}

/**
 * A migration file's text for going from `from` to `to`, with the way back after `-- whippet:down`; `null` when
 * nothing changed.
 *
 * @example
 * ```ts
 * migrationText(readSnapshot(dir, "sqlite"), snapshotOf(models, "sqlite"))?.summary; // ["create table users"]
 * ```
 */
export function migrationText(
  from: Snapshot,
  to: Snapshot,
): { readonly text: string; readonly summary: readonly string[] } | null {
  const up = diffSnapshots(from, to);
  if (up.statements.length === 0) return null;
  const down = diffSnapshots(to, from);
  const header = [
    "-- Written by whippet make:migration from the models. Read it before applying it: whippet db migrate.",
    ...up.summary.map((line) => `--   ${line}`),
  ];
  if (up.rebuild || down.rebuild) header.unshift(REBUILD_MARKER);
  const text = [...header, "", ...up.statements, "", DOWN_MARKER, ...down.statements, ""].join("\n");
  return { text, summary: up.summary };
}

/**
 * The statements that create the models' tables from nothing, for tests and `testData`.
 *
 * @example
 * ```ts
 * createTablesSql([users, posts], "sqlite").join("\n");
 * ```
 */
export function createTablesSql(models: readonly AnyModel[], dialect: Dialect): readonly string[] {
  return diffSnapshots({ version: 1, dialect, tables: {} }, snapshotOf(models, dialect)).statements;
}
