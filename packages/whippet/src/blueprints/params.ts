/**
 * Reading what a client sent to a blueprint (decision 0602): path ids and filter values are coerced to their
 * column's kind, and a list's query string may only name the filters, sorts and fields the blueprint allows.
 */
import type { Column } from "../data/columns";
import type { BlueprintPlan } from "./define";

/**
 * A value read from text, or why not.
 *
 * @example
 * ```ts
 * const read: Coerced = { ok: true, value: 42 };
 * ```
 */
export type Coerced = { readonly ok: true; readonly value: unknown } | { readonly ok: false };

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const MAX_TEXT = 1000;

/**
 * Reads a path id or a filter value as its column's kind. JSON columns are never read (they cannot be filters).
 *
 * @example
 * ```ts
 * coerce(idColumn, "42"); // { ok: true, value: 42 }
 * coerce(idColumn, "4x"); // { ok: false }
 * ```
 */
export function coerce(column: Column, text: string): Coerced {
  const no: Coerced = { ok: false };
  if (text.length === 0 || text.length > MAX_TEXT) return no;
  switch (column.kind) {
    case "integer":
      return /^-?\d{1,15}$/.test(text) ? { ok: true, value: Number(text) } : no;
    case "number": {
      const value = Number(text);
      return text.trim() === text && Number.isFinite(value) ? { ok: true, value } : no;
    }
    case "boolean":
      return text === "true" || text === "false" ? { ok: true, value: text === "true" } : no;
    case "uuid":
      return UUID.test(text) ? { ok: true, value: text.toLowerCase() } : no;
    case "choice": {
      const value = column.choices.find((choice) => String(choice) === text);
      return value === undefined ? no : { ok: true, value };
    }
    case "date": {
      const time = Date.parse(text);
      return Number.isNaN(time) ? no : { ok: true, value: new Date(time) };
    }
    case "string":
      return { ok: true, value: text };
    case "json":
      return no;
  }
}

/**
 * What a list request asked for, checked.
 *
 * @example
 * ```ts
 * const query: ListQuery = { where: { status: "published" }, order: [["createdAt", "desc"]], page: 1, perPage: 20, fields: ["id"] };
 * ```
 */
export interface ListQuery {
  readonly where: Readonly<Record<string, unknown>>;
  readonly order: readonly (readonly [string, "asc" | "desc"])[];
  readonly page: number;
  readonly perPage: number;
  readonly fields: readonly string[];
}

/**
 * The result of {@link listQuery}: the query, or the message of a 400.
 *
 * @example
 * ```ts
 * const read: ListRead = { ok: false, error: '"role" is not a filter.' };
 * ```
 */
export type ListRead =
  { readonly ok: true; readonly query: ListQuery } | { readonly ok: false; readonly error: string };

const RESERVED = new Set(["page", "perPage", "sort", "fields"]);

function positive(text: string | null, fallback: number): number | null {
  if (text === null) return fallback;
  return /^\d{1,6}$/.test(text) && Number(text) >= 1 ? Number(text) : null;
}

/**
 * Reads `?filter=value&sort=-column,other&page=2&perPage=50&fields=a,b` against what the blueprint allows. Every
 * other name, a repeated name, an unknown column and a page over `maxPerPage` are refused, so a client can never
 * reach a column the blueprint did not list.
 *
 * @example
 * ```ts
 * const read = listQuery(plan, new URLSearchParams("status=draft&sort=-createdAt"));
 * ```
 */
export function listQuery(plan: BlueprintPlan, search: URLSearchParams): ListRead {
  const where: Record<string, unknown> = {};
  for (const name of new Set(search.keys())) {
    if (search.getAll(name).length > 1) return { ok: false, error: `${JSON.stringify(name)} is given more than once.` };
    if (RESERVED.has(name)) continue;
    const column = plan.filters.get(name);
    if (column === undefined) {
      const allowed = [...plan.filters.keys()];
      return {
        ok: false,
        error: `${JSON.stringify(name)} is not a filter.${allowed.length > 0 ? ` Filter by: ${allowed.join(", ")}.` : ""}`,
      };
    }
    const value = coerce(column, search.get(name) ?? "");
    if (!value.ok) return { ok: false, error: `${JSON.stringify(name)} has a value of the wrong kind.` };
    where[name] = value.value;
  }
  const order: [string, "asc" | "desc"][] = [];
  for (const part of (search.get("sort") ?? "").split(",").filter((item) => item !== "")) {
    const column = part.startsWith("-") ? part.slice(1) : part;
    if (!plan.sort.has(column)) {
      const allowed = [...plan.sort];
      return {
        ok: false,
        error: `${JSON.stringify(column)} cannot be sorted by.${allowed.length > 0 ? ` Sort by: ${allowed.join(", ")}.` : ""}`,
      };
    }
    if (!order.some(([name]) => name === column)) order.push([column, part.startsWith("-") ? "desc" : "asc"]);
  }
  // The key last, so pages are stable when the sorted columns tie.
  if (!order.some(([name]) => name === plan.model.primaryKey)) order.push([plan.model.primaryKey, "asc"]);
  const page = positive(search.get("page"), 1);
  if (page === null) return { ok: false, error: '"page" must be a whole number from 1.' };
  const perPage = positive(search.get("perPage"), plan.perPage);
  if (perPage === null || perPage > plan.maxPerPage) {
    return { ok: false, error: `"perPage" must be a whole number from 1 to ${String(plan.maxPerPage)}.` };
  }
  const fields = fieldsSelection(plan, search.get("fields"));
  if (fields === null) return { ok: false, error: `"fields" may list: ${plan.fields.join(", ")}.` };
  return { ok: true, query: { where, order, page, perPage, fields } };
}

/**
 * The columns `?fields=a,b` picks, the key always included, or `null` when it names a column the blueprint does
 * not answer. Without it, every allowed field.
 *
 * @example
 * ```ts
 * fieldsSelection(plan, "title"); // ["id", "title"]
 * ```
 */
export function fieldsSelection(plan: BlueprintPlan, text: string | null): readonly string[] | null {
  if (text === null || text === "") return plan.fields;
  const names = text.split(",").filter((name) => name !== "");
  if (names.some((name) => !plan.fields.includes(name))) return null;
  return [...new Set([plan.model.primaryKey, ...names])];
}
