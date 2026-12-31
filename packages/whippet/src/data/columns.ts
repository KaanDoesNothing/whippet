/**
 * How a model's `t` schema becomes a database column (decision 0551): one kind per schema, a SQL type per dialect,
 * and the conversions between JavaScript values and what each database stores.
 */
import type { TSchema } from "elysia";
import { quote, type Dialect } from "./sql";

/** TypeBox marks `t.Optional(...)` with this symbol; `Symbol.for` returns TypeBox's own. */
const OPTIONAL = Symbol.for("TypeBox.Optional");

/**
 * What a column stores.
 *
 * @example
 * ```ts
 * describeColumn("age", t.Integer()).kind; // "integer"
 * ```
 */
export type ColumnKind = "integer" | "number" | "string" | "uuid" | "boolean" | "date" | "json" | "choice";

/**
 * One column of a model, read from its schema.
 *
 * @example
 * ```ts
 * const column: Column = describeColumn("role", t.Optional(t.UnionEnum(["user", "admin"])));
 * column.default; // "user"
 * ```
 */
export interface Column {
  readonly name: string;
  readonly kind: ColumnKind;
  /** `t.Nullable(...)`: the column accepts `NULL`. */
  readonly nullable: boolean;
  /** `t.Optional(...)`: an insert may leave it out; its `default` (or `NULL`) fills it. */
  readonly optional: boolean;
  /** The SQL default: the schema's `default` on an optional column, else `undefined`. */
  readonly default: unknown;
  /** The allowed values of a `t.UnionEnum` or a union of literals. */
  readonly choices: readonly (string | number)[];
}

type Json = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null;

/** The branches of a union, or `[]`. */
function branches(schema: Json): Json[] {
  const anyOf = schema.anyOf;
  return Array.isArray(anyOf) ? anyOf.filter(isRecord) : [];
}

function choicesOf(schema: Json): (string | number)[] {
  const isChoice = (value: unknown): value is string | number => typeof value === "string" || typeof value === "number";
  if (Array.isArray(schema.enum)) return schema.enum.filter(isChoice);
  const list = branches(schema).map((branch) => branch.const);
  return list.length > 0 && list.every(isChoice) ? list : [];
}

/** The kind of a schema that is not nullable, or `null` for one a column cannot store. */
function kindOf(schema: Json): ColumnKind | null {
  if (choicesOf(schema).length > 0) return "choice";
  const types = new Set([schema.type, ...branches(schema).map((branch) => branch.type)]);
  // Elysia's `t.Date()` is a union of a Date, date strings and a number; its first branch says Date.
  if (types.has("Date")) return "date";
  // `t.Integer()` and `t.Numeric()` are unions of a numeric string and a number; the number branch decides.
  if (types.has("integer")) return "integer";
  if (types.has("number")) return "number";
  if (types.has("boolean")) return "boolean";
  if (types.has("object") || types.has("array")) return "json";
  if (types.has("string")) return schema.format === "uuid" ? "uuid" : "string";
  return null;
}

/**
 * Reads one column schema. Throws for a schema no column can hold, such as `t.BigInt()` or a union of mixed types.
 *
 * @example
 * ```ts
 * describeColumn("bio", t.Nullable(t.String())); // { kind: "string", nullable: true, optional: false, ... }
 * ```
 */
export function describeColumn(name: string, schema: TSchema): Column {
  const optional = OPTIONAL in schema;
  const parts = branches(schema);
  const nullable = parts.some((branch) => branch.type === "null");
  const inner = nullable ? parts.find((branch) => branch.type !== "null") : schema;
  const kind = inner === undefined ? null : kindOf(inner);
  if (kind === null || inner === undefined) {
    throw new TypeError(
      `defineModel: the column ${name} has a schema no column can hold. Use t.String, t.Integer, t.Number, ` +
        `t.Boolean, t.Date, t.UnionEnum, t.Object or t.Array, wrapped in t.Nullable or t.Optional as needed.`,
    );
  }
  // Only an optional column has a SQL default: `t.UnionEnum` sets `default` to its first value on its own, and a
  // required column must be given on every insert anyway.
  const fallback: unknown = optional ? (schema.default ?? inner.default) : undefined;
  return { name, kind, nullable, optional, default: fallback, choices: kind === "choice" ? choicesOf(inner) : [] };
}

/**
 * The column's SQL type in `dialect`.
 *
 * @example
 * ```ts
 * sqlType(describeColumn("at", t.Date()), "postgres"); // "TIMESTAMPTZ"
 * ```
 */
export function sqlType(column: Column, dialect: Dialect): string {
  const postgres = dialect === "postgres";
  switch (column.kind) {
    case "integer":
      return "INTEGER";
    case "number":
      return postgres ? "DOUBLE PRECISION" : "REAL";
    case "boolean":
      return postgres ? "BOOLEAN" : "INTEGER";
    case "date":
      return postgres ? "TIMESTAMPTZ" : "TEXT";
    case "json":
      return postgres ? "JSONB" : "TEXT";
    case "uuid":
      return postgres ? "UUID" : "TEXT";
    default:
      return "TEXT";
  }
}

/** A `Date` from a date, an ISO string or milliseconds; an invalid date for anything else. */
const asDate = (value: unknown): Date =>
  value instanceof Date ? value : new Date(typeof value === "string" || typeof value === "number" ? value : Number.NaN);

/** A string as a SQL literal. Only used for defaults and choices written in the model, never for input. */
const literalString = (text: string) => `'${text.replaceAll("'", "''")}'`;

/**
 * The column's default as SQL, or `null` when it has none.
 *
 * @example
 * ```ts
 * sqlDefault(describeColumn("on", t.Optional(t.Boolean({ default: true }))), "sqlite"); // "1"
 * ```
 */
export function sqlDefault(column: Column, dialect: Dialect): string | null {
  const value = column.default;
  if (value === undefined) return null;
  if (value === null) return "NULL";
  if (typeof value === "boolean") return dialect === "postgres" ? String(value).toUpperCase() : value ? "1" : "0";
  if (typeof value === "number") return String(value);
  if (typeof value === "string" && column.kind !== "json") return literalString(value);
  if (column.kind === "json") return literalString(JSON.stringify(value)) + (dialect === "postgres" ? "::jsonb" : "");
  throw new TypeError(`defineModel: the default of ${column.name} must be a string, number, boolean or JSON value.`);
}

/**
 * The `CHECK` that keeps a choice column to its values, or `null`.
 *
 * @example
 * ```ts
 * sqlCheck(describeColumn("role", t.UnionEnum(["a", "b"]))); // "\"role\" IN ('a', 'b')"
 * ```
 */
export function sqlCheck(column: Column): string | null {
  if (column.choices.length === 0) return null;
  const values = column.choices.map((choice) => (typeof choice === "number" ? String(choice) : literalString(choice)));
  return `${quote(column.name)} IN (${values.join(", ")})`;
}

/**
 * A value as `dialect` stores it: SQLite keeps booleans as 0 and 1, dates as ISO text and JSON as text. A date
 * given as a string or number is turned into a `Date` first.
 *
 * @example
 * ```ts
 * toDatabase(describeColumn("on", t.Boolean()), true, "sqlite"); // 1
 * ```
 */
export function toDatabase(column: Column, value: unknown, dialect: Dialect): unknown {
  if (value === null || value === undefined) return null;
  const sqlite = dialect === "sqlite";
  switch (column.kind) {
    case "boolean":
      return sqlite ? (value === true ? 1 : 0) : value === true;
    case "date": {
      const date = asDate(value);
      if (Number.isNaN(date.getTime())) {
        throw new TypeError(`The column ${column.name} needs a date; ${JSON.stringify(value)} is not one.`);
      }
      return sqlite ? date.toISOString() : date;
    }
    case "json":
      return JSON.stringify(value);
    default:
      return value;
  }
}

/**
 * A stored value as the model's schema describes it.
 *
 * @example
 * ```ts
 * fromDatabase(describeColumn("at", t.Date()), "2026-12-30T10:00:00.000Z"); // Date
 * ```
 */
export function fromDatabase(column: Column, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  switch (column.kind) {
    case "boolean":
      return value === true || value === 1 || value === 1n;
    case "date":
      return asDate(value);
    case "json":
      return typeof value === "string" ? (JSON.parse(value) as unknown) : value;
    case "integer":
    case "number":
      // Postgres sends NUMERIC and BIGINT results (such as a count) as strings.
      return typeof value === "string" || typeof value === "bigint" ? Number(value) : value;
    default:
      return value;
  }
}
