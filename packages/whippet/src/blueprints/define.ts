/**
 * Blueprints (decisions 0600 to 0609): REST endpoints under `/api/<model>` generated from models that opt in. This
 * module declares them and checks them when the app starts; `handle.ts` answers requests.
 */
import { getSchemaValidator, t, type TSchema } from "elysia";
import type { Column } from "../data/columns";
import type { Data, ModelMap } from "../data/data";
import type { AnyModel, InsertOf, RowOf } from "../data/model";
import type { Page, Where } from "../data/query";
import type { Fragment } from "../data/sql";
import type { MaybePromise } from "../accounts/types";
import type { ResolvedContext } from "../session/types";

/**
 * The endpoints a blueprint can answer: `list` (`GET /api/posts`), `show` (`GET /api/posts/:id`), `create`
 * (`POST /api/posts`), `update` (`PATCH /api/posts/:id`) and `delete` (`DELETE /api/posts/:id`).
 *
 * @example
 * ```ts
 * const actions: BlueprintAction[] = ["list", "show"];
 * ```
 */
export type BlueprintAction = "list" | "show" | "create" | "update" | "delete";

/** Column names of a model's rows. */
type ColumnOf<Mo extends AnyModel> = keyof RowOf<Mo> & string;
/** Columns a client may send: the declared ones except the primary key. */
type WritableOf<Mo extends AnyModel> = Exclude<keyof InsertOf<Mo> & string, Mo["primaryKey"]>;

/**
 * The blueprint of one model.
 *
 * @example
 * ```ts
 * const posts: BlueprintOptions<typeof postsModel> = {
 *   actions: ["list", "show", "create"],
 *   filters: ["status"],
 *   sort: ["createdAt"],
 *   fields: ["title", "body", "createdAt"],
 *   writable: ["title", "body"],
 *   assign: (ctx) => ({ authorId: currentUser(ctx)!.id }),
 * };
 * ```
 */
export interface BlueprintOptions<Mo extends AnyModel = AnyModel> {
  /** The endpoints to answer; any other method on the paths is a 405. */
  readonly actions: readonly BlueprintAction[];
  /**
   * The `definePolicy` name checked for each request as `"<policy>.<action>"`. Default: the model's key. Without a
   * policy of that name every request is refused.
   */
  readonly policy?: string;
  /** Columns a list may be filtered by with `?column=value` (equality). Default: none. */
  readonly filters?: readonly ColumnOf<Mo>[];
  /** Columns a list may be sorted by with `?sort=column` or `?sort=-column`. Default: none. */
  readonly sort?: readonly ColumnOf<Mo>[];
  /**
   * Columns answered, and those `?fields=` may pick from; the primary key is always answered. Required when
   * `list`, `show`, `create` or `update` is enabled, since they answer rows (decision 0815): no column is
   * answered by default.
   */
  readonly fields?: readonly ColumnOf<Mo>[];
  /** Columns `create` and `update` accept; any other field in a body is a 422. Default: none. */
  readonly writable?: readonly WritableOf<Mo>[];
  /** Rows per page when `?perPage` is not given. Default 20. */
  readonly perPage?: number;
  /** The largest `?perPage`; a larger one is a 400. Default 100, at most 1000. */
  readonly maxPerPage?: number;
  /**
   * Conditions every list, show, update and delete adds, such as the user's own rows. May be async; a policy's
   * loaded data is there with `policyData(ctx, policy)`.
   */
  readonly scope?: (ctx: ResolvedContext) => MaybePromise<Where<RowOf<Mo>> | Fragment | undefined>;
  /** Values the server sets on `create`, over the body's, such as the author. May be async. */
  readonly assign?: (ctx: ResolvedContext) => MaybePromise<Partial<InsertOf<Mo>>>;
}

/**
 * The argument of {@link defineBlueprints}: the app's data object and a blueprint per model that opts in, by the
 * model's key in `defineData({ models })`.
 *
 * @example
 * ```ts
 * const options: BlueprintsOptions<{ posts: typeof posts }> = {
 *   data: db,
 *   models: { posts: { actions: ["list"], fields: ["title"] } },
 * };
 * ```
 */
export interface BlueprintsOptions<M extends ModelMap> {
  readonly data: Data<M>;
  readonly models: { readonly [K in keyof M & string]?: BlueprintOptions<M[K]> };
}

/** A row as the blueprint handles it. */
export type LooseRow = Record<string, unknown>;

/** The calls of a query the handlers use, without the model's types. */
export interface LooseQuery {
  where(conditions: Readonly<Record<string, unknown>> | Fragment): LooseQuery;
  orderBy(column: string, direction: "asc" | "desc"): LooseQuery;
  first(): Promise<LooseRow | null>;
  paginate(page: number, perPage: number): Promise<Page<LooseRow>>;
}

/** The calls of a table the handlers use, without the model's types. */
export interface LooseTable {
  where(conditions: Readonly<Record<string, unknown>> | Fragment): LooseQuery;
  insert(values: Readonly<Record<string, unknown>>): Promise<LooseRow>;
  update(id: unknown, patch: Readonly<Record<string, unknown>>): Promise<LooseRow | null>;
  delete(id: unknown): Promise<boolean>;
}

/** A body validator made from the writable columns. */
export type BodyCheck = ReturnType<typeof getSchemaValidator<TSchema>>;

/**
 * One checked blueprint, ready to answer requests.
 *
 * @example
 * ```ts
 * plan.path; // "/api/posts"
 * ```
 */
export interface BlueprintPlan {
  /** The model's key, also the path segment. */
  readonly name: string;
  readonly path: string;
  readonly model: AnyModel;
  readonly table: LooseTable;
  readonly key: Column;
  readonly actions: ReadonlySet<BlueprintAction>;
  readonly policy: string;
  readonly filters: ReadonlyMap<string, Column>;
  readonly sort: ReadonlySet<string>;
  readonly fields: readonly string[];
  readonly writable: ReadonlySet<string>;
  readonly perPage: number;
  readonly maxPerPage: number;
  readonly scope: (ctx: ResolvedContext) => MaybePromise<Readonly<Record<string, unknown>> | Fragment | undefined>;
  readonly assign: (ctx: ResolvedContext) => MaybePromise<Readonly<Record<string, unknown>>>;
  readonly create: BodyCheck;
  readonly update: BodyCheck;
}

/**
 * Checked blueprints, made by {@link defineBlueprints}, for the `blueprints` option.
 *
 * @example
 * ```ts
 * const blueprints: Blueprints = defineBlueprints({ data: db, models: { posts: { actions: ["list"], fields: ["title"] } } });
 * ```
 */
export interface Blueprints {
  /** Always `"blueprints"`: marks the value `defineBlueprints` returned. Not written by hand. */
  readonly kind: "blueprints";
  /** One plan per model that opted in, checked by `defineBlueprints`. Not written by hand. */
  readonly plans: readonly BlueprintPlan[];
}

const ACTIONS: readonly BlueprintAction[] = ["list", "show", "create", "update", "delete"];
const MAX_PER_PAGE = 1000;

function fail(where: string, problem: string): never {
  throw new TypeError(`whippet: blueprints.models.${where}: ${problem}`);
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** Checks a list of column names against what is allowed, keeping their order. */
function namesIn<T extends string>(
  where: string,
  given: readonly T[] | undefined,
  allowed: readonly T[],
  what: string,
): T[] {
  for (const name of given ?? []) {
    if (!allowed.includes(name)) {
      fail(where, `${JSON.stringify(name)} is not ${what}. Use one of: ${allowed.join(", ")}.`);
    }
  }
  return [...new Set(given ?? [])];
}

function size(where: string, value: number | undefined, fallback: number, max: number): number {
  const result = value ?? fallback;
  if (!Number.isInteger(result) || result < 1 || result > max) {
    fail(where, `${String(value)} is not a whole number from 1 to ${String(max)}. Pick a number in that range.`);
  }
  return result;
}

function planOf(name: string, model: AnyModel, table: unknown, options: BlueprintOptions): BlueprintPlan {
  if (!/^[a-z][\w-]*$/i.test(name)) fail(name, "the key must be letters, digits, '-' or '_'. Rename the model key.");
  if (!isRecord(table) || table.model !== model) {
    fail(name, `${name} is not a model of the data object. Add it to defineData({ models }).`);
  }
  const actions = new Set(namesIn(`${name}.actions`, options.actions, ACTIONS, "an action"));
  if (actions.size === 0) fail(`${name}.actions`, `list at least one of ${ACTIONS.join(", ")}.`);
  const columns = model.columns.map((column) => column.name);
  const declared = Object.keys(model.schema.properties).filter((column) => column !== model.primaryKey);
  const filters = namesIn(`${name}.filters`, options.filters, columns, `a column of ${model.name}`);
  for (const filter of filters) {
    if (model.columns.find((column) => column.name === filter)?.kind === "json") {
      fail(`${name}.filters`, `${JSON.stringify(filter)} is a JSON column, which cannot be filtered. Remove it.`);
    }
  }
  const writable = namesIn(`${name}.writable`, options.writable, declared, `a writable column of ${model.name}`);
  if ((actions.has("create") || actions.has("update")) && writable.length === 0) {
    fail(`${name}.writable`, "create and update need the columns a client may send. List them in `writable`.");
  }
  const perPage = size(`${name}.perPage`, options.perPage, 20, MAX_PER_PAGE);
  const maxPerPage = size(`${name}.maxPerPage`, options.maxPerPage, Math.max(100, perPage), MAX_PER_PAGE);
  if (perPage > maxPerPage) fail(`${name}.perPage`, `${String(perPage)} is over maxPerPage. Lower it.`);
  const fields = namesIn(`${name}.fields`, options.fields, columns, `a column of ${model.name}`);
  // Every column by default would answer a password hash or an internal note to anyone the policy lets read
  // (decisions 0798 and 0815), so the answered columns are listed like the writable ones.
  const answering = ACTIONS.filter((action) => action !== "delete" && actions.has(action));
  if (answering.length > 0 && options.fields === undefined) {
    fail(
      `${name}.fields`,
      `${answering.join(", ")} answer rows, so list the columns a client may read: fields: [${columns
        .filter((column) => column !== model.primaryKey)
        .slice(0, 3)
        .map((column) => JSON.stringify(column))
        .join(", ")}]. The primary key is always answered.`,
    );
  }
  const key = model.columns.find((column) => column.name === model.primaryKey);
  if (key === undefined) fail(name, `${model.name} has no primary key column.`);
  const properties: Readonly<Record<string, TSchema>> = model.schema.properties;
  const shape = Object.fromEntries(writable.map((column) => [column, properties[column] ?? t.Unknown()]));
  return {
    name,
    path: `/api/${name}`,
    model,
    // Checked above to be the data object's table of this model; the handlers use it without its row types.
    table: table as unknown as LooseTable,
    key,
    actions,
    policy: options.policy ?? name,
    filters: new Map(filters.map((filter) => [filter, model.columns.find((column) => column.name === filter) ?? key])),
    sort: new Set(namesIn(`${name}.sort`, options.sort, columns, `a column of ${model.name}`)),
    // The key is always answered: a client needs it to address the row.
    fields: [...new Set([model.primaryKey, ...fields])],
    writable: new Set(writable),
    perPage,
    maxPerPage,
    scope: options.scope ?? (() => undefined),
    assign: options.assign ?? (() => ({})),
    create: getSchemaValidator(t.Object(shape), {}),
    update: getSchemaValidator(t.Partial(t.Object(shape)), {}),
  };
}

/**
 * Declares the blueprint REST endpoints of the models that opt in, for the `blueprints` option. Each model gets
 * `/api/<key>` and `/api/<key>/:id`, validated by its schema, limited to the listed filters, sorts, fields and
 * writable columns, and authorized by the policy of the same name. Everything is checked here, so a typo stops
 * the app at startup.
 *
 * @example
 * ```ts
 * // whippet.config.ts
 * import { defineBlueprints } from "whippet-lang/data";
 * import db from "./app/db";
 *
 * export default defineConfig({
 *   blueprints: defineBlueprints({
 *     data: db,
 *     models: {
 *       posts: {
 *         actions: ["list", "show", "create"],
 *         filters: ["status"],
 *         sort: ["createdAt"],
 *         fields: ["title", "status", "createdAt"],
 *         writable: ["title"],
 *       },
 *     },
 *   }),
 * });
 * ```
 */
export function defineBlueprints<const M extends ModelMap>(options: BlueprintsOptions<M>): Blueprints {
  const plans: BlueprintPlan[] = [];
  for (const [name, blueprint] of Object.entries(options.models)) {
    if (blueprint === undefined) continue;
    const model = options.data.models[name];
    if (model === undefined) {
      fail(
        name,
        `${JSON.stringify(name)} is not a model key of the data object. Use one of: ${Object.keys(options.data.models).join(", ")}.`,
      );
    }
    // Each entry was typed against its own model; the plan reads it without the row types.
    plans.push(planOf(name, model, Reflect.get(options.data, name), blueprint as BlueprintOptions));
  }
  return Object.freeze({ kind: "blueprints", plans: Object.freeze(plans) });
}
