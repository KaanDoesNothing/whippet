/**
 * Answering blueprint requests (decisions 0601 to 0605). Every request is authorized by the model's policy before
 * anything is read or validated; rows the user may not see are answered as missing, so ids cannot be probed.
 */
import { applySchemaDefaults } from "elysia/schema";
import { can } from "../accounts/authorize";
import { currentUser } from "../accounts/user";
import { apiError } from "../router/file-routes";
import { traced } from "../telemetry/instrument";
import type { ResolvedContext } from "../session/types";
import type { BlueprintAction, BlueprintPlan, Blueprints, BodyCheck, LooseRow } from "./define";
import { coerce, fieldsSelection, listQuery } from "./params";

/**
 * What a blueprint handler receives from the plugin.
 *
 * @example
 * ```ts
 * const input: BlueprintInput = { request, ctx, params: { id: "1" }, body: undefined };
 * ```
 */
export interface BlueprintInput {
  readonly request: Request;
  readonly ctx: ResolvedContext;
  readonly params: Readonly<Record<string, string | undefined>>;
  readonly body: unknown;
}

/**
 * One path and method the plugin registers.
 *
 * @example
 * ```ts
 * for (const route of routes) app.route(route.method, route.path, (c) => route.handle(c));
 * ```
 */
export interface BlueprintRoute {
  readonly method: string;
  readonly path: string;
  readonly handle: (input: BlueprintInput) => Promise<Response>;
}

/**
 * How the handlers report faults.
 *
 * @example
 * ```ts
 * const options: BlueprintRouteOptions = { taken: [], production: true, log: console.error };
 * ```
 */
export interface BlueprintRouteOptions {
  /** The app's own server routes; a blueprint path one of them uses is left to it. */
  readonly taken: readonly { readonly path: string }[];
  readonly production: boolean;
  readonly log: (error: unknown, id: string) => void;
}

/** Methods registered on every blueprint path, so a disabled one is a 405 rather than a 404. */
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

interface Issue {
  readonly path: string;
  readonly message: string;
}

function json(status: number, value: unknown, headers: Readonly<Record<string, string>> = {}): Response {
  // Answers depend on who asks: never stored by shared caches.
  return Response.json(value, { status, headers: { "cache-control": "private, no-store", ...headers } });
}

function error(status: number, message: string, extra: Readonly<Record<string, unknown>> = {}): Response {
  return json(status, { status, error: message, ...extra });
}

const notFoundResponse = (): Response => error(404, "Not found");

function allowed(ctx: ResolvedContext, plan: BlueprintPlan, action: BlueprintAction, subject?: LooseRow): boolean {
  const ability = `${plan.policy}.${action}`;
  return subject === undefined ? can(ctx, ability) : can(ctx, ability, subject);
}

/** 401 for a guest (so a client knows to sign in), 403 for a user the policy refuses. */
function refused(ctx: ResolvedContext): Response {
  if (currentUser(ctx) === null) {
    return json(401, { status: 401, error: "Unauthorized" }, { "www-authenticate": "Bearer" });
  }
  return error(403, "Forbidden");
}

function pick(row: LooseRow, fields: readonly string[]): LooseRow {
  return Object.fromEntries(fields.map((field) => [field, row[field] ?? null]));
}

/** The row at `:id` within the scope, or `null`, including for an id of the wrong kind. */
async function findRow(plan: BlueprintPlan, ctx: ResolvedContext, raw: string | undefined): Promise<LooseRow | null> {
  const id = coerce(plan.key, raw ?? "");
  if (!id.ok) return null;
  const query = plan.table.where({ [plan.model.primaryKey]: id.value });
  const scope = await plan.scope(ctx);
  return (scope === undefined ? query : query.where(scope)).first();
}

/** Checks a JSON body: only writable fields, then the model's schema. */
function readBody(
  plan: BlueprintPlan,
  check: BodyCheck,
  request: Request,
  body: unknown,
  defaults: boolean,
): { ok: true; value: Record<string, unknown> } | { ok: false; response: Response } {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json\s*(;|$)/i.test(type)) {
    return { ok: false, response: error(415, "Send the body as application/json.") };
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, response: error(422, "The body must be a JSON object.") };
  }
  const issues: Issue[] = Object.keys(body)
    .filter((name) => !plan.writable.has(name))
    .map((name) => ({ path: `/${name}`, message: "Not a writable field." }));
  if (issues.length > 0) {
    return {
      ok: false,
      response: error(422, "The body has fields that cannot be set.", { issues: issues.slice(0, 10) }),
    };
  }
  if (Object.keys(body).length === 0 && !defaults) {
    return { ok: false, response: error(422, "The body sets no field.") };
  }
  // Defaults fill a new row only; on update they would overwrite what the client did not send.
  const result = check.safeParse(defaults ? applySchemaDefaults(check, { ...body }) : { ...body });
  if (!result.success) {
    // The path and message only: a summary would repeat the value.
    const found = result.errors
      .slice(0, 10)
      .flatMap((item) => (item === undefined ? [] : [{ path: item.path, message: item.message }]));
    return { ok: false, response: error(422, "The body does not match the model.", { issues: found }) };
  }
  // A successful parse of an object schema is an object.
  return { ok: true, value: result.data as Record<string, unknown> };
}

async function list(plan: BlueprintPlan, { ctx, request }: BlueprintInput): Promise<Response> {
  if (!allowed(ctx, plan, "list")) return refused(ctx);
  const read = listQuery(plan, new URL(request.url).searchParams);
  if (!read.ok) return error(400, read.error);
  const { where, order, page, perPage, fields } = read.query;
  // The scope is its own `where`, so a filter on the same column narrows it and never replaces it.
  let query = plan.table.where(where);
  const scope = await plan.scope(ctx);
  if (scope !== undefined) query = query.where(scope);
  for (const [column, direction] of order) query = query.orderBy(column, direction);
  const result = await query.paginate(page, perPage);
  // Rows the policy hides are left out; a scope that matches the `show` rule keeps pages full.
  const rows = result.rows.filter((row) => allowed(ctx, plan, "show", row)).map((row) => pick(row, fields));
  return json(200, { rows, total: result.total, page: result.page, pages: result.pages });
}

async function show(plan: BlueprintPlan, { ctx, request, params }: BlueprintInput): Promise<Response> {
  const fields = fieldsSelection(plan, new URL(request.url).searchParams.get("fields"));
  if (fields === null) return error(400, `"fields" may list: ${plan.fields.join(", ")}.`);
  const row = await findRow(plan, ctx, params.id);
  if (row === null || !allowed(ctx, plan, "show", row)) {
    return currentUser(ctx) === null ? refused(ctx) : notFoundResponse();
  }
  return json(200, pick(row, fields));
}

async function create(plan: BlueprintPlan, { ctx, request, body }: BlueprintInput): Promise<Response> {
  // A guest learns nothing about the body; a user's rule then sees the row it would create (decision 0882).
  if (currentUser(ctx) === null) return refused(ctx);
  const read = readBody(plan, plan.create, request, body, true);
  if (!read.ok) return read.response;
  const values = { ...read.value, ...(await plan.assign(ctx)) };
  if (!allowed(ctx, plan, "create", values)) return refused(ctx);
  const row = await plan.table.insert(values);
  const id = String(row[plan.model.primaryKey]);
  return json(201, pick(row, plan.fields), { location: `${plan.path}/${encodeURIComponent(id)}` });
}

async function update(plan: BlueprintPlan, { ctx, request, params, body }: BlueprintInput): Promise<Response> {
  const row = await findRow(plan, ctx, params.id);
  if (row === null || !allowed(ctx, plan, "show", row)) {
    return currentUser(ctx) === null ? refused(ctx) : notFoundResponse();
  }
  if (!allowed(ctx, plan, "update", row)) return refused(ctx);
  const read = readBody(plan, plan.update, request, body, false);
  if (!read.ok) return read.response;
  // The row as it would be after the change must pass too, so a patch cannot move it where the user may not
  // write, such as another team's project (decision 0882).
  if (!allowed(ctx, plan, "update", { ...row, ...read.value })) return refused(ctx);
  const updated = await plan.table.update(row[plan.model.primaryKey], read.value);
  return updated === null ? notFoundResponse() : json(200, pick(updated, plan.fields));
}

async function remove(plan: BlueprintPlan, { ctx, params }: BlueprintInput): Promise<Response> {
  const row = await findRow(plan, ctx, params.id);
  if (row === null || !allowed(ctx, plan, "show", row)) {
    return currentUser(ctx) === null ? refused(ctx) : notFoundResponse();
  }
  if (!allowed(ctx, plan, "delete", row)) return refused(ctx);
  await plan.table.delete(row[plan.model.primaryKey]);
  return new Response(null, { status: 204, headers: { "cache-control": "private, no-store" } });
}

type Handler = (plan: BlueprintPlan, input: BlueprintInput) => Promise<Response>;

const COLLECTION: Readonly<Partial<Record<string, readonly [BlueprintAction, Handler]>>> = {
  GET: ["list", list],
  POST: ["create", create],
};
const MEMBER: Readonly<Partial<Record<string, readonly [BlueprintAction, Handler]>>> = {
  GET: ["show", show],
  PATCH: ["update", update],
  DELETE: ["delete", remove],
};

/**
 * Whether `thrown` is a unique-constraint failure: `SQLITE_CONSTRAINT_UNIQUE` or `_PRIMARYKEY` from `bun:sqlite`,
 * or SQLSTATE `23505` from Postgres through `Bun.SQL`, which reports it in `errno`.
 */
function isUniqueViolation(thrown: unknown): boolean {
  if (typeof thrown !== "object" || thrown === null) return false;
  const code: unknown = Reflect.get(thrown, "code");
  const errno: unknown = Reflect.get(thrown, "errno");
  return [code, errno].some(
    (value) => value === "SQLITE_CONSTRAINT_UNIQUE" || value === "SQLITE_CONSTRAINT_PRIMARYKEY" || value === "23505",
  );
}

/** Elysia paths compared without parameter names: `/api/posts/:id` and `/api/posts/:postId` are the same route. */
const shape = (path: string): string => path.replace(/:[^/]+/g, ":");

function routesOf(
  plan: BlueprintPlan,
  path: string,
  table: typeof COLLECTION,
  options: BlueprintRouteOptions,
): BlueprintRoute[] {
  const enabled = METHODS.filter((method) => {
    const entry = table[method];
    return entry !== undefined && plan.actions.has(entry[0]);
  });
  if (enabled.length === 0 || options.taken.some((route) => shape(route.path) === shape(path))) return [];
  const allow = enabled.join(", ");
  return METHODS.map((method) => {
    const entry = table[method];
    const handler = entry !== undefined && plan.actions.has(entry[0]) ? entry[1] : undefined;
    return {
      method,
      path,
      handle: async (input: BlueprintInput): Promise<Response> => {
        if (handler === undefined) return json(405, { status: 405, error: "Method not allowed" }, { allow });
        try {
          return await traced("blueprint", { "http.route": path, "whippet.blueprint.method": method }, () =>
            handler(plan, input),
          );
        } catch (thrown) {
          // A write that breaks a unique index is the client's conflict, not a server fault (decision 0627).
          if (isUniqueViolation(thrown)) return error(409, "A row with the same unique value already exists.");
          // A guard in `scope` or `assign` may throw Unauthorized or Forbidden; anything else is logged as a 500.
          return (
            apiError(thrown, "UNKNOWN", { production: options.production, log: options.log }) ??
            error(500, "Internal server error")
          );
        }
      },
    };
  });
}

/**
 * The routes of every blueprint, except the paths the app's own server routes already answer, so a file in
 * `app/api` replaces a generated endpoint.
 *
 * @example
 * ```ts
 * const routes = blueprintRoutes(blueprints, { taken: apiTable.routes, production, log });
 * ```
 */
export function blueprintRoutes(blueprints: Blueprints, options: BlueprintRouteOptions): BlueprintRoute[] {
  return blueprints.plans.flatMap((plan) => [
    ...routesOf(plan, plan.path, COLLECTION, options),
    ...routesOf(plan, `${plan.path}/:id`, MEMBER, options),
  ]);
}
