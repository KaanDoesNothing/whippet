/**
 * The query builder (decision 0553): immutable chains that compile to one parameterized statement each. Names come
 * only from the model, values only as parameters. Relations load with `with(...)`: one extra query per relation for
 * the whole result, never one per row.
 */
import { fromDatabase, toDatabase, type Column } from "./columns";
import type { Driver, RawRow } from "./driver";
import type { ModelChange, ModelEvent } from "./events";
import type { AnyModel } from "./model";
import { noteTag } from "../server/cache-tags";
import { noteQuery, type QueryHint } from "./checks";
import { checking } from "./scope";
import { ident, identsOf, isFragment, join, param, raw, render, sql, type Fragment } from "./sql";

/**
 * One page of rows, the shape paging uses across Whippet (the admin example's `Page<T>`).
 *
 * @example
 * ```ts
 * const page: Page<User> = await db.users.orderBy("name").paginate(2, 20);
 * page.pages; // how many pages there are, at least 1
 * ```
 */
export interface Page<T> {
  rows: T[];
  total: number;
  /** The page shown, from 1, clamped to the pages there are. */
  page: number;
  pages: number;
}

/**
 * Comparisons for one column in `where`.
 *
 * @example
 * ```ts
 * db.users.where({ age: { gte: 18, lt: 65 }, name: { like: "A%" } });
 * ```
 */
export interface Operators<V> {
  readonly eq?: V;
  readonly ne?: V;
  readonly gt?: V;
  readonly gte?: V;
  readonly lt?: V;
  readonly lte?: V;
  readonly in?: readonly V[];
  readonly notIn?: readonly V[];
  readonly like?: string;
  /** `true`: `IS NULL`; `false`: `IS NOT NULL`. */
  readonly null?: boolean;
}

/**
 * Conditions on columns, joined with `AND`: a value is `=`, `null` is `IS NULL`, an array is `IN`, an object holds
 * {@link Operators}. `undefined` throws, because skipping the condition would widen an update or a delete.
 *
 * @example
 * ```ts
 * const where: Where<User> = { role: ["admin", "staff"], deletedAt: null };
 * ```
 */
export type Where<Row> = {
  readonly [K in keyof Row]?: Row[K] | readonly NonNullable<Row[K]>[] | Operators<NonNullable<Row[K]>>;
};

/**
 * Sort order: column names to `"asc"` or `"desc"`, in the order given.
 *
 * @example
 * ```ts
 * const order: OrderBy<User> = { createdAt: "desc", id: "desc" };
 * ```
 */
export type OrderBy<Row> = { readonly [K in keyof Row]?: "asc" | "desc" };

/** Which soft-deleted rows a query sees. */
type Trashed = "without" | "with" | "only";

/** What a query holds; every builder call returns a copy with one change. */
export interface QueryState {
  readonly model: AnyModel;
  readonly where: readonly Fragment[];
  readonly order: readonly (readonly [string, "asc" | "desc"])[];
  readonly limit: number | null;
  readonly offset: number | null;
  readonly with: readonly string[];
  readonly trashed: Trashed;
}

/** What a query needs from its data object: the database, the other models, and where changes go. */
export interface QueryContext {
  readonly driver: Driver;
  readonly model: (name: string) => AnyModel;
  /** The data object's models by the keys the app gave them, for the N+1 check's advice. */
  readonly models: Readonly<Record<string, AnyModel>>;
  readonly changed: (change: ModelChange) => Promise<void>;
}

const OPERATORS: Readonly<Record<string, string>> = { eq: "=", ne: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };

/** Keys per `IN` list when loading relations, well under SQLite's and Postgres's parameter limits. */
const CHUNK = 500;

/**
 * The model's column called `name`, or a `TypeError` naming the model and the call.
 *
 * @example
 * ```ts
 * columnOf(users, "email", "where").kind; // "string"
 * ```
 */
export function columnOf(model: AnyModel, name: string, call: string): Column {
  const column = model.columns.find((candidate) => candidate.name === name);
  if (column === undefined) {
    throw new TypeError(`db.${model.name}.${call}: ${model.name} has no column ${JSON.stringify(name)}.`);
  }
  return column;
}

/** A value bound for `column`, converted the way the dialect stores it. */
function value(context: QueryContext, column: Column, input: unknown): Fragment {
  const stored = toDatabase(column, input, context.driver.dialect);
  return param(stored, column.kind === "json" ? "jsonb" : column.kind === "uuid" ? "uuid" : undefined);
}

const isPlainObject = (input: unknown): input is Readonly<Record<string, unknown>> =>
  typeof input === "object" && input !== null && !(input instanceof Date) && !Array.isArray(input);

/**
 * Compiles a `where` object into one fragment.
 *
 * @example
 * ```ts
 * whereFragment(context, users, { email: "ada@example.com" }); // "email" = ?
 * ```
 */
export function whereFragment(
  context: QueryContext,
  model: AnyModel,
  where: Readonly<Record<string, unknown>>,
): Fragment {
  const parts: Fragment[] = [];
  for (const [name, input] of Object.entries(where)) {
    const column = columnOf(model, name, "where");
    const left = ident(name);
    if (input === undefined) {
      throw new TypeError(
        `db.${model.name}.where: ${name} is undefined. Leave the key out, or compare with null for IS NULL.`,
      );
    }
    if (input === null) parts.push(sql`${left} IS NULL`);
    else if (Array.isArray(input)) parts.push(inList(context, column, left, input, "IN"));
    else if (isPlainObject(input) && column.kind !== "json") {
      for (const [operator, operand] of Object.entries(input)) {
        parts.push(compare(context, model, column, left, operator, operand));
      }
    } else parts.push(sql`${left} = ${value(context, column, input)}`);
  }
  return parts.length === 0 ? raw("1 = 1") : join(parts, " AND ");
}

function inList(context: QueryContext, column: Column, left: Fragment, list: readonly unknown[], op: string): Fragment {
  if (list.length === 0) return raw(op === "IN" ? "1 = 0" : "1 = 1");
  const values = list.map((item) => value(context, column, item));
  return sql`${left} ${raw(op)} (${join(values, ", ")})`;
}

function compare(
  context: QueryContext,
  model: AnyModel,
  column: Column,
  left: Fragment,
  operator: string,
  operand: unknown,
): Fragment {
  const symbol = OPERATORS[operator];
  if (symbol !== undefined) {
    if (operand === null || operand === undefined) {
      throw new TypeError(`db.${model.name}.where: ${column.name}.${operator} needs a value; use { null: true }.`);
    }
    return sql`${left} ${raw(symbol)} ${value(context, column, operand)}`;
  }
  if ((operator === "in" || operator === "notIn") && Array.isArray(operand)) {
    return inList(context, column, left, operand, operator === "in" ? "IN" : "NOT IN");
  }
  if (operator === "like" && typeof operand === "string") return sql`${left} LIKE ${operand}`;
  if (operator === "null" && typeof operand === "boolean")
    return sql`${left} ${raw(operand ? "IS NULL" : "IS NOT NULL")}`;
  throw new TypeError(
    `db.${model.name}.where: ${column.name} has an unknown comparison ${JSON.stringify(operator)}. ` +
      `Use eq, ne, gt, gte, lt, lte, in, notIn, like or null.`,
  );
}

/**
 * A row as the model describes it: each column converted from what the database stores.
 *
 * @example
 * ```ts
 * fromRow(users, { id: 1, active: 1 }); // { id: 1, active: true, ... }
 * ```
 */
export function fromRow(model: AnyModel, row: RawRow): RawRow {
  const out: RawRow = {};
  for (const column of model.columns) out[column.name] = fromDatabase(column, row[column.name]);
  return out;
}

/** The WHERE clause of a query, with the soft-delete filter. */
function whereClause(state: QueryState): Fragment {
  const parts = [...state.where];
  if (state.model.softDeletes && state.trashed !== "with") {
    parts.push(raw(`"deletedAt" ${state.trashed === "only" ? "IS NOT NULL" : "IS NULL"}`));
  }
  return parts.length === 0 ? raw("") : sql` WHERE ${join(parts, " AND ")}`;
}

async function rows(context: QueryContext, query: Fragment, hint?: () => QueryHint): Promise<RawRow[]> {
  const { text, params } = render(query, context.driver.dialect);
  // One boolean outside development; the hint is only built while checking (decision 0751).
  if (checking()) noteQuery(text, params, hint === undefined ? null : hint());
  return context.driver.all(text, params);
}

/** What the N+1 check needs about a query: its model and the columns its conditions name. */
const hintOf = (context: QueryContext, state: QueryState) => (): QueryHint => ({
  model: state.model,
  models: context.models,
  columns: [...new Set(state.where.flatMap(identsOf))],
});

/**
 * The rows of a query, with its relations loaded.
 *
 * @example
 * ```ts
 * await selectRows(context, state);
 * ```
 */
export async function selectRows(context: QueryContext, state: QueryState): Promise<RawRow[]> {
  // The response is tagged with the models it read, for CDN purging (decision 0743).
  noteTag(state.model.name);
  const order = state.order.map(([name, direction]) => sql`${ident(name)} ${raw(direction.toUpperCase())}`);
  const orderBy = order.length === 0 ? raw("") : sql` ORDER BY ${join(order, ", ")}`;
  let page = raw("");
  if (state.limit !== null || state.offset !== null) {
    // SQLite needs a LIMIT before an OFFSET; -1 means no limit there, as ALL does in Postgres.
    const none = raw(context.driver.dialect === "postgres" ? "ALL" : "-1");
    const limit = state.limit === null ? none : param(state.limit);
    page = sql` LIMIT ${limit}${state.offset === null ? raw("") : sql` OFFSET ${state.offset}`}`;
  }
  const found = await rows(
    context,
    sql`SELECT * FROM ${ident(state.model.name)}${whereClause(state)}${orderBy}${page}`,
    hintOf(context, state),
  );
  const converted = found.map((row) => fromRow(state.model, row));
  for (const name of state.with) await loadRelation(context, state.model, converted, name);
  return converted;
}

/**
 * How many rows match a query (limit and offset ignored).
 *
 * @example
 * ```ts
 * await countRows(context, state); // 42
 * ```
 */
export async function countRows(context: QueryContext, state: QueryState): Promise<number> {
  noteTag(state.model.name);
  const [row] = await rows(
    context,
    sql`SELECT COUNT(*) AS ${ident("count")} FROM ${ident(state.model.name)}${whereClause(state)}`,
    hintOf(context, state),
  );
  return Number(row?.count ?? 0);
}

const unique = (values: unknown[]): (string | number)[] => [
  ...new Set(values.filter((item): item is string | number => typeof item === "string" || typeof item === "number")),
];

async function rowsWhereIn(context: QueryContext, model: AnyModel, column: string, keys: (string | number)[]) {
  const found: RawRow[] = [];
  const target = columnOf(model, column, "with");
  for (let start = 0; start < keys.length; start += CHUNK) {
    const state: QueryState = {
      model,
      where: [inList(context, target, ident(column), keys.slice(start, start + CHUNK), "IN")],
      order: [[model.primaryKey, "asc"]],
      limit: null,
      offset: null,
      with: [],
      trashed: "without",
    };
    found.push(...(await selectRows(context, state)));
  }
  return found;
}

/** Sets `rows[i][name]` to the related rows, with one query per chunk of keys. */
async function loadRelation(context: QueryContext, model: AnyModel, rows: RawRow[], name: string): Promise<void> {
  const relation = model.relations[name];
  if (relation === undefined) {
    throw new TypeError(`db.${model.name}.with: ${model.name} has no relation ${JSON.stringify(name)}.`);
  }
  const target = context.model(relation.target);
  if (relation.kind === "belongsTo") {
    const keys = unique(rows.map((row) => row[relation.foreignKey]));
    const related = await rowsWhereIn(context, target, target.primaryKey, keys);
    const byKey = new Map(related.map((row) => [row[target.primaryKey], row]));
    for (const row of rows) row[name] = byKey.get(row[relation.foreignKey]) ?? null;
    return;
  }
  const keys = unique(rows.map((row) => row[model.primaryKey]));
  const related = await rowsWhereIn(context, target, relation.foreignKey, keys);
  const groups = new Map<unknown, RawRow[]>();
  for (const row of related) {
    const key = row[relation.foreignKey];
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [row]);
    else group.push(row);
  }
  for (const row of rows) {
    const group = groups.get(row[model.primaryKey]) ?? [];
    row[name] = relation.kind === "hasMany" ? group : (group[0] ?? null);
  }
}

const idsOf = (model: AnyModel, list: readonly RawRow[]): (string | number)[] =>
  unique(list.map((row) => row[model.primaryKey]));

/** Reports a change to the data object; a write that touched no row reports nothing. */
async function report(context: QueryContext, model: AnyModel, event: ModelEvent, changed: RawRow[]): Promise<void> {
  if (changed.length > 0)
    await context.changed({ model: model.name, event, ids: idsOf(model, changed), rows: changed });
}

/** `SET` assignments of a patch, with `updatedAt` when the model keeps timestamps. */
function assignments(context: QueryContext, model: AnyModel, patch: Readonly<Record<string, unknown>>, call: string) {
  const entries = Object.entries(patch).filter(([, input]) => input !== undefined);
  if (model.timestamps && !("updatedAt" in patch)) entries.push(["updatedAt", new Date()]);
  if (entries.length === 0) throw new TypeError(`db.${model.name}.${call}: the patch sets no column.`);
  return join(
    entries.map(([name, input]) => sql`${ident(name)} = ${value(context, columnOf(model, name, call), input)}`),
    ", ",
  );
}

/**
 * Updates the rows a query matches and returns them, converted. Throws without a `where`, so a forgotten condition
 * cannot rewrite the whole table.
 *
 * @example
 * ```ts
 * await updateRows(context, state, { role: "admin" });
 * ```
 */
export async function updateRows(
  context: QueryContext,
  state: QueryState,
  patch: Readonly<Record<string, unknown>>,
  event: ModelEvent = "updated",
): Promise<RawRow[]> {
  guard(state, "update");
  const set = assignments(context, state.model, patch, "update");
  const found = await rows(context, sql`UPDATE ${ident(state.model.name)} SET ${set}${whereClause(state)} RETURNING *`);
  const converted = found.map((row) => fromRow(state.model, row));
  await report(context, state.model, event, converted);
  return converted;
}

/**
 * Deletes the rows a query matches: sets `deletedAt` on a soft-deleting model unless `force`. Returns the rows.
 *
 * @example
 * ```ts
 * await deleteRows(context, state, false);
 * ```
 */
export async function deleteRows(context: QueryContext, state: QueryState, force: boolean): Promise<RawRow[]> {
  guard(state, "delete");
  if (state.model.softDeletes && !force) return updateRows(context, state, { deletedAt: new Date() }, "deleted");
  const found = await rows(context, sql`DELETE FROM ${ident(state.model.name)}${whereClause(state)} RETURNING *`);
  const converted = found.map((row) => fromRow(state.model, row));
  await report(context, state.model, "deleted", converted);
  return converted;
}

function guard(state: QueryState, call: string): void {
  if (state.where.length === 0) {
    throw new TypeError(
      `db.${state.model.name}.${call}: add a where(...) first. To change every row, say so: where(sql\`1 = 1\`).`,
    );
  }
  if (state.limit !== null || state.offset !== null || state.order.length > 0 || state.with.length > 0) {
    throw new TypeError(`db.${state.model.name}.${call}: limit, offset, orderBy and with apply to reads only.`);
  }
}

/**
 * Inserts rows and returns them as stored, with generated keys, defaults and timestamps. Rows with the same columns
 * go in one statement.
 *
 * @example
 * ```ts
 * await insertRows(context, users, [{ email: "ada@example.com" }]);
 * ```
 */
export async function insertRows(
  context: QueryContext,
  model: AnyModel,
  values: readonly Readonly<Record<string, unknown>>[],
): Promise<RawRow[]> {
  const now = new Date();
  const key = model.columns.find((column) => column.name === model.primaryKey);
  const prepared = values.map((input) => {
    if (!isPlainObject(input)) throw new TypeError(`db.${model.name}.insert: give an object of column values.`);
    const row: Record<string, unknown> = {};
    for (const [name, item] of Object.entries(input)) {
      columnOf(model, name, "insert");
      if (item !== undefined) row[name] = item;
    }
    if (key?.kind === "uuid" && row[model.primaryKey] === undefined) row[model.primaryKey] = crypto.randomUUID();
    if (model.timestamps) {
      row.createdAt ??= now;
      row.updatedAt ??= now;
    }
    return row;
  });
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of prepared) {
    const signature = Object.keys(row).join(",");
    const group = groups.get(signature);
    if (group === undefined) groups.set(signature, [row]);
    else group.push(row);
  }
  const inserted: RawRow[] = [];
  const table = ident(model.name);
  for (const group of groups.values()) {
    const names = Object.keys(group[0] ?? {});
    const columns = names.map((name) => columnOf(model, name, "insert"));
    // DEFAULT VALUES inserts one row, so each empty object is a statement of its own.
    const statements =
      names.length === 0
        ? group.map(() => sql`INSERT INTO ${table} DEFAULT VALUES RETURNING *`)
        : [
            sql`INSERT INTO ${table} (${join(names.map(ident), ", ")}) VALUES ${join(
              group.map(
                (row) =>
                  sql`(${join(
                    columns.map((column) => value(context, column, row[column.name])),
                    ", ",
                  )})`,
              ),
              ", ",
            )} RETURNING *`,
          ];
    const hint = () => ({ model, models: context.models, columns: [] });
    for (const statement of statements) inserted.push(...(await rows(context, statement, hint)));
  }
  const converted = inserted.map((row) => fromRow(model, row));
  await report(context, model, "created", converted);
  return converted;
}

/**
 * A where fragment from an object or a raw fragment.
 *
 * @example
 * ```ts
 * toWhere(context, users, sql`lower("email") = ${email}`);
 * ```
 */
export function toWhere(context: QueryContext, model: AnyModel, where: unknown): Fragment {
  if (isFragment(where)) return sql`(${where})`;
  if (!isPlainObject(where))
    throw new TypeError(`db.${model.name}.where: give an object of conditions or a sql\`\` fragment.`);
  return whereFragment(context, model, where);
}
