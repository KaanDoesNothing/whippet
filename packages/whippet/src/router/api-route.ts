/**
 * Server routes at request time (decisions 0210 and 0211): a module under `app/api` exports one handler per HTTP
 * method (`GET`, `POST`, ...), each a plain function or a {@link defineRoute} with `t` schemas. The answer is JSON:
 * a returned value is serialised, a `Response` is sent as it is, and nothing is `204 No Content`.
 */
import { getSchemaValidator, type Static, type TSchema } from "elysia";
import { applySchemaDefaults } from "elysia/schema";
import { pathToFileURL } from "node:url";
import { notFound, redirect } from "../index";
import type { ResolvedContext, SessionHandle } from "../session/types";
import type { ApiEntry } from "./api-scan";
import { runMiddleware, withHeaders } from "./middleware";
import { validator, type Validator } from "./page";
import { parseSize, type SizeString } from "../server/size";
import { sourceFile, traced } from "../telemetry/instrument";

/** Path parameters before validation. */
export type RawParams = Readonly<Record<string, string | undefined>>;
/** The query string before validation: the last value of each name. */
export type RawQuery = Readonly<Record<string, string | undefined>>;

/**
 * What a server-route handler receives. `params`, `query` and `body` are typed by the schemas of
 * {@link defineRoute}; a plain function gets them as Elysia parsed them.
 *
 * @example
 * ```ts
 * export function GET({ params, ctx }: ApiContext) {
 *   return { id: params.id, signedIn: ctx.session.data !== null };
 * }
 * ```
 */
export interface ApiContext<Params = RawParams, Query = RawQuery, Body = unknown> {
  readonly request: Request;
  readonly url: URL;
  readonly params: Params;
  readonly query: Query;
  /** The parsed body (JSON, form or text); `undefined` for `GET` and `HEAD`. */
  readonly body: Body;
  /** The request's resolved context, as `ctx` in `@route`. */
  readonly ctx: ResolvedContext;
  readonly session: SessionHandle;
  /** Headers added to the response, the same object middleware wrote to. */
  readonly headers: Headers;
  /** Throws a redirect (303). */
  readonly redirect: (url: string) => never;
  /** Throws a 404, answered as `{ "status": 404, "error": "Not found" }`. */
  readonly notFound: () => never;
}

/**
 * What a handler may return: a `Response`, nothing (204), or a value sent as JSON.
 *
 * @example
 * ```ts
 * const result: ApiResult = { ok: true }; // a server route returning this sends it as JSON
 * ```
 */
export type ApiResult = Response | object | string | number | boolean | null | undefined;

/**
 * A server-route handler.
 *
 * @example
 * ```ts
 * export const GET: ApiHandler = () => ({ ok: true });
 * ```
 */
export type ApiHandler<Params = RawParams, Query = RawQuery, Body = unknown> = (
  context: ApiContext<Params, Query, Body>,
) => ApiResult | Promise<ApiResult>;

type StaticOr<Schema, Fallback> = Schema extends TSchema ? Static<Schema> : Fallback;

/**
 * The argument of {@link defineRoute}: optional `t` schemas and the handler they type.
 *
 * @example
 * ```ts
 * const definition: RouteDefinition<TObject<{ id: TInteger }>> = { params: t.Object({ id: t.Integer() }), handler };
 * ```
 */
export interface RouteDefinition<
  Params extends TSchema | undefined = undefined,
  Query extends TSchema | undefined = undefined,
  Body extends TSchema | undefined = undefined,
> {
  /** Path parameters, coerced from strings (`t.Integer()` turns `"42"` into `42`). Invalid: `404`. */
  readonly params?: Params;
  /** The query string, coerced like `params`. Invalid: `400`. */
  readonly query?: Query;
  /** The body, as sent; properties the schema does not name are removed. Invalid: `422`. */
  readonly body?: Body;
  /**
   * The largest body this method reads, in bytes or `"10mb"`; a larger one is answered `413` (decision 0480).
   * Defaults to `http.maxBody` (`"1mb"`), or `uploads.maxRequestSize` (`"16mb"`) for form posts.
   */
  readonly maxBody?: number | SizeString;
  readonly handler: ApiHandler<StaticOr<Params, RawParams>, StaticOr<Query, RawQuery>, StaticOr<Body, unknown>>;
}

const DEFINED: unique symbol = Symbol.for("whippet-lang.api-route");

/**
 * A handler with schemas, made by {@link defineRoute}.
 *
 * @example
 * ```ts
 * export const POST: DefinedRoute = defineRoute({ body: t.Object({ name: t.String() }), handler: ({ body }) => body });
 * ```
 */
export interface DefinedRoute {
  readonly [DEFINED]: true;
  readonly params: TSchema | undefined;
  readonly query: TSchema | undefined;
  readonly body: TSchema | undefined;
  readonly maxBody: number | undefined;
  readonly handler: ApiHandler<never, never, never>;
}

/**
 * Defines a server-route handler with `t` schemas for `params`, `query` and `body`, which type the handler's
 * context and are checked before it runs.
 *
 * @example
 * ```ts
 * // app/api/users/[id].ts
 * import { t } from "elysia";
 * import { defineRoute } from "whippet-lang/app";
 *
 * export const GET = defineRoute({
 *   params: t.Object({ id: t.Integer() }),
 *   handler: ({ params, notFound }) => findUser(params.id) ?? notFound(),
 * });
 * ```
 */
export function defineRoute<
  Params extends TSchema | undefined = undefined,
  Query extends TSchema | undefined = undefined,
  Body extends TSchema | undefined = undefined,
>(definition: RouteDefinition<Params, Query, Body>): DefinedRoute {
  return Object.freeze({
    [DEFINED]: true as const,
    params: definition.params,
    query: definition.query,
    body: definition.body,
    maxBody: definition.maxBody === undefined ? undefined : parseSize(definition.maxBody, "defineRoute({ maxBody })"),
    // Stored with `never` parameters: the router validates each part with its schema before calling, so the
    // handler gets the types it declared.
    handler: definition.handler,
  });
}

function isDefinedRoute(value: unknown): value is DefinedRoute {
  return typeof value === "object" && value !== null && DEFINED in value;
}

/** The methods a server route may export, in the order `Allow` lists them. */
export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;
type Method = (typeof METHODS)[number];

interface Handler {
  readonly params: Validator | null;
  readonly query: Validator | null;
  readonly body: BodyValidator | null;
  readonly maxBody: number | undefined;
  readonly handler: ApiHandler<never, never, never>;
}

type ApiModule = ReadonlyMap<Method, Handler>;
type BodyValidator = ReturnType<typeof getSchemaValidator<TSchema>>;

function bodyValidator(schema: TSchema | undefined): BodyValidator | null {
  if (schema === undefined) return null;
  // `normalize` with `additionalProperties: false` removes unknown properties instead of refusing them, so a client
  // can never set a field the schema does not name.
  return getSchemaValidator(schema, { additionalProperties: false, normalize: true });
}

function handlerOf(value: unknown, file: string, method: string): Handler {
  if (isDefinedRoute(value)) {
    return {
      params: validator(value.params ?? null),
      query: validator(value.query ?? null),
      body: bodyValidator(value.body),
      maxBody: value.maxBody,
      handler: value.handler,
    };
  }
  if (typeof value === "function") {
    // A plain function receives the unvalidated context; its signature is the documented contract of ApiHandler.
    return {
      params: null,
      query: null,
      body: null,
      maxBody: undefined,
      handler: value as ApiHandler<never, never, never>,
    };
  }
  throw new TypeError(`${file}: export ${method} must be a function or defineRoute({ handler }).`);
}

async function importApi(file: string): Promise<ApiModule> {
  const module: unknown = await import(pathToFileURL(file).href);
  const handlers = new Map<Method, Handler>();
  for (const method of METHODS) {
    const value: unknown = typeof module === "object" && module !== null ? Reflect.get(module, method) : undefined;
    if (value !== undefined) handlers.set(method, handlerOf(value, file, method));
  }
  if (handlers.size === 0) {
    throw new TypeError(`${file} exports no handler: export a function named after an HTTP method, such as GET.`);
  }
  return handlers;
}

const cache = new Map<string, Promise<ApiModule>>();

/** Imports a server route once per process, as pages are; a failed import is retried on the next request. */
function loadApi(file: string): Promise<ApiModule> {
  let found = cache.get(file);
  if (found === undefined) {
    found = importApi(file);
    cache.set(file, found);
    found.catch(() => cache.delete(file));
  }
  return found;
}

/**
 * The `maxBody` a route's method declares with `defineRoute`, or `undefined` for the app's default. Imports the
 * route, as its first request would.
 *
 * @example
 * ```ts
 * const limit = (await routeMaxBody(entry, "POST")) ?? 1024 * 1024;
 * ```
 */
export async function routeMaxBody(entry: ApiEntry, method: string): Promise<number | undefined> {
  const module = await loadApi(entry.file);
  // A method the route does not export is answered 405 after parsing; its body gets the app's default limit.
  const known = METHODS.find((name) => name === method);
  return known === undefined ? undefined : module.get(known)?.maxBody;
}

/**
 * A JSON error answer: `{ "status": 404, "error": "Not found" }`, with more fields when given.
 *
 * @example
 * ```ts
 * return jsonError(405, "Method not allowed", {}, { allow: "GET" });
 * ```
 */
export function jsonError(
  status: number,
  error: string,
  extra: Readonly<Record<string, unknown>> = {},
  headers: Readonly<Record<string, string>> = {},
): Response {
  return Response.json({ status, error, ...extra }, { status, headers });
}

interface Issue {
  readonly path: string;
  readonly message: string;
}

type Checked = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly issues: Issue[] };

// Coercing validators (params and query) report no details, so `issues` is left out rather than sent empty.
const issuesOf = (issues: readonly Issue[]): Readonly<Record<string, unknown>> => (issues.length > 0 ? { issues } : {});

function validate(check: Validator | BodyValidator | null, value: unknown): Checked {
  if (check === null) return { ok: true, value };
  // Defaults are applied to a copy: the parsed body and Elysia's params belong to the request.
  const copy: unknown = Array.isArray(value)
    ? [...(value as unknown[])]
    : typeof value === "object" && value !== null
      ? { ...value }
      : value;
  const result = check.safeParse(applySchemaDefaults(check, copy));
  if (result.success) return { ok: true, value: result.data };
  // The path and message only: Elysia's summary repeats the value, which may be a password.
  return {
    ok: false,
    issues: result.errors
      .slice(0, 10)
      .flatMap((error) => (error === undefined ? [] : [{ path: error.path, message: error.message }])),
  };
}

/** Elysia names a catch-all `*` and leaves it encoded; the handler gets it decoded, under its file's name. */
function namedParams(entry: ApiEntry, params: RawParams): RawParams | null {
  if (entry.rest === null) return params;
  const { "*": rest, ...named } = params;
  try {
    return { ...named, [entry.rest]: decodeURIComponent(rest ?? "") };
  } catch {
    return null;
  }
}

/**
 * What the plugin passes to {@link handleApi} for one request.
 *
 * @example
 * ```ts
 * const request: ApiRequest = { request, params, query, body, context, middleware: [] };
 * ```
 */
export interface ApiRequest {
  readonly request: Request;
  readonly params: RawParams;
  readonly query: RawQuery;
  readonly body: unknown;
  readonly context: ResolvedContext;
  /** The global middleware files (`app/middleware`), which run before the route's own `_middleware.ts`. */
  readonly middleware: readonly string[];
  /**
   * Development only: told why a params schema refused a request, which is answered with a bare 404 (decision
   * 0481).
   */
  readonly warn?: ((message: string) => void) | undefined;
}

function toResponse(result: ApiResult): Response {
  if (result instanceof Response) return result;
  if (result === undefined) return new Response(null, { status: 204 });
  return Response.json(result);
}

const throwRedirect = (url: string): never => {
  throw redirect(url);
};
const throwNotFound = (): never => {
  throw notFound();
};

/**
 * Answers one request to a server route: middleware, then the method's handler with validated input.
 *
 * @example
 * ```ts
 * app.get(entry.path, ({ request, params, query, body, whippet }) =>
 *   handleApi(entry, { request, params, query, body, context: whippet, middleware: [] }),
 * );
 * ```
 */
export async function handleApi(entry: ApiEntry, input: ApiRequest): Promise<Response> {
  const module = await loadApi(entry.file);
  const url = new URL(input.request.url);
  const params = namedParams(entry, input.params);
  if (params === null) return jsonError(404, "Not found");
  const headers = new Headers();
  const session = input.context.session;
  const route = { kind: "api", path: entry.path } as const;
  const base = { request: input.request, url, params, ctx: input.context, session, headers };
  const early = await runMiddleware([...input.middleware, ...entry.middleware], { ...base, route });
  if (early !== null) return withHeaders(early, headers);

  // Elysia answers `HEAD` with the `GET` route and drops the body. The plugin registers only METHODS, so the
  // request method is one of them.
  const method = (input.request.method === "HEAD" ? "GET" : input.request.method) as Method;
  const handler = module.get(method);
  const allow = METHODS.filter((name) => module.has(name)).join(", ");
  if (handler === undefined) {
    if (method === "OPTIONS") return withHeaders(new Response(null, { status: 204, headers: { allow } }), headers);
    return withHeaders(jsonError(405, "Method not allowed", {}, { allow }), headers);
  }
  const validParams = validate(handler.params, params);
  if (!validParams.ok) {
    // A pattern that lost its backslashes in a string (`"\."` is `"."`) refuses every real value; the message
    // shows the pattern as compiled, which makes that visible. Values are left out: they may be private.
    const why = validParams.issues.map((issue) => `${issue.path}: ${issue.message}`).join("; ");
    input.warn?.(`whippet: ${method} ${entry.path}: the params schema refused the request (${why}); answered 404.`);
    return withHeaders(jsonError(404, "Not found"), headers);
  }
  const validQuery = validate(handler.query, input.query);
  if (!validQuery.ok) {
    return withHeaders(
      jsonError(400, "The query string does not match the route's schema.", issuesOf(validQuery.issues)),
      headers,
    );
  }
  const validBody = validate(handler.body, input.body);
  if (!validBody.ok) {
    return withHeaders(
      jsonError(422, "The body does not match the route's schema.", issuesOf(validBody.issues)),
      headers,
    );
  }
  const context: ApiContext<unknown, unknown> = {
    ...base,
    params: validParams.value,
    query: validQuery.value,
    body: validBody.value,
    redirect: throwRedirect,
    notFound: throwNotFound,
  };
  // The handler's declared types are what its schemas produced; `never` parameters accept the validated context.
  const result = await traced(
    "handler",
    { "http.route": entry.path, "code.file.path": sourceFile(entry.file) },
    async () => handler.handler(context as ApiContext<never, never, never>),
  );
  return withHeaders(toResponse(result), headers);
}
