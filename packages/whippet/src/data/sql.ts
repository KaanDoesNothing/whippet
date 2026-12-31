/**
 * SQL fragments (decision 0553): the one way text and values meet. A fragment keeps the text and the values apart
 * until a dialect renders it with its own placeholders, so a value is always a parameter and never part of the SQL.
 */

/**
 * The databases the data layer speaks to.
 *
 * @example
 * ```ts
 * if (db.dialect === "postgres") console.log("on Postgres");
 * ```
 */
export type Dialect = "sqlite" | "postgres";

/** One piece of a fragment: literal SQL text, a bound value, or an identifier that was checked and is quoted. */
type Part =
  { readonly text: string } | { readonly value: unknown; readonly cast?: string } | { readonly ident: string };

const FRAGMENT = Symbol.for("whippet.sql");

/**
 * SQL text with its values kept apart, made by {@link sql}. Run it with `db.query(fragment)`, or pass it to
 * `where(...)` or into another `sql` template.
 *
 * @example
 * ```ts
 * const recent: Fragment = sql`"createdAt" > ${since}`;
 * ```
 */
export interface Fragment {
  readonly [FRAGMENT]: readonly Part[];
}

/** Names the data layer accepts as tables and columns: letters, digits and underscores, starting with a letter. */
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

/**
 * Whether `value` can be used as a table or column name.
 *
 * @example
 * ```ts
 * isIdentifier("createdAt"); // true
 * isIdentifier("users; DROP"); // false
 * ```
 */
export function isIdentifier(value: string): boolean {
  return IDENTIFIER.test(value);
}

/**
 * The names a fragment quotes with `ident`, in order: the columns a `where` compares, for the N+1 check.
 *
 * @example
 * ```ts
 * identsOf(sql`${ident("userId")} = ${7}`); // ["userId"]
 * ```
 */
export function identsOf(fragment: Fragment): string[] {
  return fragment[FRAGMENT].flatMap((part) => ("ident" in part ? [part.ident] : []));
}

/**
 * Whether `value` is a {@link Fragment}.
 *
 * @example
 * ```ts
 * isFragment(sql`1`); // true
 * ```
 */
export function isFragment(value: unknown): value is Fragment {
  return typeof value === "object" && value !== null && FRAGMENT in value;
}

const make = (parts: readonly Part[]): Fragment => Object.freeze({ [FRAGMENT]: parts });

/**
 * Builds a fragment from a tagged template. Every `${value}` becomes a parameter; an array becomes a parenthesized
 * list of parameters (for `IN`); a fragment is inserted as it is. There is no way to splice a string into the SQL
 * text, so user input cannot change the statement.
 *
 * @example
 * ```ts
 * import { sql } from "whippet-lang/data";
 * const rows = await db.query<{ id: number }>(sql`SELECT id FROM users WHERE email = ${email}`);
 * const some = sql`id IN ${[1, 2, 3]}`; // id IN (?, ?, ?)
 * ```
 */
export function sql(strings: TemplateStringsArray, ...values: readonly unknown[]): Fragment {
  const parts: Part[] = [];
  strings.forEach((text, index) => {
    if (text !== "") parts.push({ text });
    if (index >= values.length) return;
    const value = values[index];
    if (isFragment(value)) parts.push(...value[FRAGMENT]);
    else if (Array.isArray(value)) parts.push(...list(value));
    else parts.push({ value });
  });
  return make(parts);
}

/** `(?, ?, ?)` for the values; `(NULL)` for none, which matches nothing in `IN` and stays valid SQL. */
function list(values: readonly unknown[]): Part[] {
  if (values.length === 0) return [{ text: "(NULL)" }];
  const parts: Part[] = [{ text: "(" }];
  values.forEach((value, index) => {
    if (index > 0) parts.push({ text: ", " });
    parts.push({ value });
  });
  parts.push({ text: ")" });
  return parts;
}

/**
 * A quoted table or column name, for raw SQL that needs a name chosen at run time. Throws for anything that is not
 * a plain identifier, so a name from a request cannot inject SQL.
 *
 * @example
 * ```ts
 * const column = ident(sortBy); // "createdAt" -> "createdAt", quoted
 * await db.query(sql`SELECT * FROM users ORDER BY ${column}`);
 * ```
 */
export function ident(name: string): Fragment {
  if (!isIdentifier(name)) {
    throw new TypeError(`ident(${JSON.stringify(name)}): a name is letters, digits and underscores, such as "userId".`);
  }
  return make([{ ident: name }]);
}

/** Literal SQL text the data layer wrote itself (never from input). Internal. */
export function raw(text: string): Fragment {
  return make([{ text }]);
}

/** One bound value, with an optional cast for Postgres (`$1::jsonb`). Internal. */
export function param(value: unknown, cast?: string): Fragment {
  return make([cast === undefined ? { value } : { value, cast }]);
}

/**
 * Joins fragments with a separator. Internal.
 *
 * @example
 * ```ts
 * join([sql`a = ${1}`, sql`b = ${2}`], " AND ");
 * ```
 */
export function join(fragments: readonly Fragment[], separator: string): Fragment {
  const parts: Part[] = [];
  fragments.forEach((fragment, index) => {
    if (index > 0) parts.push({ text: separator });
    parts.push(...fragment[FRAGMENT]);
  });
  return make(parts);
}

/**
 * A fragment as the database receives it: text with the dialect's placeholders, and the values in order.
 *
 * @example
 * ```ts
 * const query: RenderedQuery = render(sql`SELECT ${1}`, "postgres"); // { text: "SELECT $1", params: [1] }
 * ```
 */
export interface RenderedQuery {
  readonly text: string;
  readonly params: unknown[];
}

/**
 * Renders a fragment for `dialect`: `?` placeholders for SQLite, `$1` for Postgres; identifiers in double quotes,
 * which both accept.
 *
 * @example
 * ```ts
 * render(sql`SELECT * FROM t WHERE id = ${1}`, "sqlite"); // { text: "SELECT * FROM t WHERE id = ?", params: [1] }
 * ```
 */
export function render(fragment: Fragment, dialect: Dialect): RenderedQuery {
  let text = "";
  const params: unknown[] = [];
  for (const part of fragment[FRAGMENT]) {
    if ("text" in part) text += part.text;
    else if ("ident" in part) text += quote(part.ident);
    else {
      params.push(part.value);
      const cast = dialect === "postgres" && part.cast !== undefined ? `::${part.cast}` : "";
      text += dialect === "postgres" ? `$${params.length.toString()}${cast}` : "?";
    }
  }
  return { text, params };
}

/**
 * A quoted identifier. Callers check names with {@link isIdentifier} first, so there is nothing to escape.
 *
 * @example
 * ```ts
 * quote("userId"); // "\"userId\""
 * ```
 */
export function quote(name: string): string {
  return `"${name}"`;
}
