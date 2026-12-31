/**
 * What a compiled `@route` section becomes (decision 0110): a {@link PageRoute} exported as `route` next to the
 * component, which the router runs once per request before rendering, and {@link routeData}, which hands its
 * result to the template.
 *
 * Kept free of Elysia at runtime: `t` reaches the schemas as an argument from the router, so components without
 * `@route` never load Elysia through the runtime.
 */
import type { t as ElysiaT } from "elysia";
import type { ResolvedContext } from "../session/types";
import type { RenderContext } from "./component";
import type { Deferred } from "./defer";

/** Elysia's schema builder, as `t` in `@route`. */
export type SchemaBuilder = typeof ElysiaT;

/** The schemas of a `@route` section; `null` when the section has no `params` or `query` line. */
export interface RouteSchemas {
  readonly params: unknown;
  readonly query: unknown;
}

/**
 * What the loads of a `@route` section see: the validated `params` and `query`, the request's context, `t`, and
 * the built-ins `redirect()` and `notFound()`, which throw.
 *
 * @example
 * ```ts
 * const input: RouteInput = { params: { id: 1 }, query: {}, ctx, t, redirect, notFound, defer };
 * ```
 */
export interface RouteInput {
  readonly params: Readonly<Record<string, unknown>>;
  readonly query: Readonly<Record<string, unknown>>;
  readonly ctx: ResolvedContext;
  readonly t: SchemaBuilder;
  readonly redirect: (url: string) => never;
  readonly notFound: () => never;
  /** Starts a slow load without waiting for it; the template shows it with `@await` (decision 0740). */
  readonly defer: <T>(value: T | PromiseLike<T>) => Deferred<T>;
}

/** What compiled code passes to {@link route}. */
export interface RouteDefinition<Data> {
  /** Builds the schemas with the `t` the router passes in. Called once per page. */
  readonly schemas: (t: SchemaBuilder) => RouteSchemas;
  /** Runs the loads in order and returns everything the template may read: `params`, `query` and each load. */
  readonly load: (input: RouteInput) => Promise<Data>;
}

const ROUTE: unique symbol = Symbol.for("whippet-lang.route");

/**
 * A compiled `@route` section, exported as `route` from a page module.
 *
 * @example
 * ```ts
 * import * as page from "./pages/users/[id].whip";
 * if (isPageRoute(page.route)) await page.route.load(input);
 * ```
 */
export interface PageRoute<Data> extends RouteDefinition<Data> {
  readonly [ROUTE]: true;
}

/**
 * Creates the `route` export of a page from compiled code.
 *
 * @example
 * ```ts
 * export const route = route({
 *   schemas: (t) => ({ params: t.Object({ id: t.Integer() }), query: null }),
 *   async load({ params, query }) { return { params, query }; },
 * });
 * ```
 */
export function route<Data>(definition: RouteDefinition<Data>): PageRoute<Data> {
  return Object.freeze({ [ROUTE]: true as const, schemas: definition.schemas, load: definition.load });
}

/**
 * Whether a module's `route` export is a compiled `@route` section, also across duplicate copies of the runtime.
 *
 * @example
 * ```ts
 * isPageRoute(module.route); // false for a page without `@route`
 * ```
 */
export function isPageRoute(value: unknown): value is PageRoute<Readonly<Record<string, unknown>>> {
  return typeof value === "object" && value !== null && ROUTE in value;
}

/**
 * The result of the page's `@route` section, which the router passes to `render`. Throws when the component
 * is rendered without it, for example through `render()` in a hand-written route.
 *
 * @example
 * ```ts
 * const { params, query, user } = routeData($ctx, $route, "users/[id]");
 * ```
 */
export function routeData<Data>(ctx: RenderContext, route: PageRoute<Data>, id: string): Data {
  if (ctx.route === undefined) {
    throw new TypeError(
      `${id} has a @route section, so it renders only as a page: mount its pages directory with ` +
        `whippet({ pages: "./app/pages" }) instead of rendering it with render().`,
    );
  }
  // `route` is passed only for its type: the router hands over exactly what this `route.load` returned.
  return ctx.route as Data;
}
