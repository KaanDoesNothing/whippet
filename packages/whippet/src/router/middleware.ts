/**
 * Middleware (decision 0212): plain functions in `app/middleware/*.ts` (every file route) and `_middleware.ts` in a
 * directory of `app/pages` or `app/api` (the routes below it). They run before any `@route` load or server-route
 * handler, and may answer the request themselves, throw `redirect()` or `notFound()`, or add response headers.
 */
import { readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { notFound, redirect } from "../index";
import type { ResolvedContext, SessionHandle } from "../session/types";
import { sourceFile, traced } from "../telemetry/instrument";

/**
 * What a middleware function receives.
 *
 * @example
 * ```ts
 * const log = defineMiddleware(({ request, route }) => console.log(request.method, route.path));
 * ```
 */
export interface MiddlewareContext {
  readonly request: Request;
  readonly url: URL;
  /** The matched file route: its Elysia path (`/users/:id`) and whether it is a page or a server route. */
  readonly route: { readonly kind: "page" | "api"; readonly path: string };
  /** Path parameters as strings, before any schema ran; a catch-all is under its file name. */
  readonly params: Readonly<Record<string, string | undefined>>;
  /** The request's resolved context, as `ctx` in `@route` and server routes. */
  readonly ctx: ResolvedContext;
  readonly session: SessionHandle;
  /** Headers added to the route's response, unless the response sets the same name itself. */
  readonly headers: Headers;
  /** Throws a redirect (303). */
  readonly redirect: (url: string) => never;
  /** Throws a 404: the nearest `404.whip` for a page, a JSON 404 for a server route. */
  readonly notFound: () => never;
}

/**
 * A middleware function. Returning a `Response` answers the request with it, and nothing after it runs; returning
 * nothing lets the next middleware, and finally the route, run.
 *
 * @example
 * ```ts
 * const requireJson: Middleware = ({ request }) =>
 *   request.method === "POST" && !request.headers.get("content-type")?.startsWith("application/json")
 *     ? Response.json({ status: 415, error: "Send JSON." }, { status: 415 })
 *     : undefined;
 * ```
 */
export type Middleware = (context: MiddlewareContext) => Response | undefined | Promise<Response | undefined>;

/**
 * Types the default export of a middleware file. Returns its argument unchanged.
 *
 * @example
 * ```ts
 * // app/middleware/headers.ts
 * import { defineMiddleware } from "whippet-lang/app";
 *
 * export default defineMiddleware(({ headers }) => {
 *   headers.set("x-frame-options", "DENY");
 * });
 * ```
 */
export function defineMiddleware(middleware: Middleware): Middleware {
  return middleware;
}

/**
 * The global middleware files of a directory (`app/middleware`), in file name order, so `01-auth.ts` runs before
 * `02-headers.ts`. Files starting with `_` or `.`, declaration files and tests are not middleware.
 *
 * @example
 * ```ts
 * listMiddleware("/repo/site/app/middleware"); // ["/repo/site/app/middleware/headers.ts"]
 * ```
 */
export function listMiddleware(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isModuleName(entry.name))
    .map((entry) => entry.name)
    .sort()
    .map((name) => join(dir, name));
}

/**
 * The global middleware files of a `middleware` option: each folder's modules in name order (as
 * `listMiddleware`; decision 0432), and files given directly, in the order of the list.
 *
 * @example
 * ```ts
 * middlewareFiles(["/repo/modules/log.ts", "/repo/site/app/middleware"]);
 * ```
 */
export function middlewareFiles(sources: readonly string[]): string[] {
  return sources.flatMap((source) =>
    statSync(source, { throwIfNoEntry: false })?.isDirectory() === true
      ? listMiddleware(source)
      : isModuleName(basename(source))
        ? [source]
        : [],
  );
}

/**
 * Whether a file name is a route or middleware module: `.ts`, not `_`- or `.`-prefixed, not `.d.ts`, `.test.ts`
 * or `.spec.ts`.
 *
 * @example
 * ```ts
 * isModuleName("users.ts"); // true
 * isModuleName("users.test.ts"); // false
 * ```
 */
export function isModuleName(name: string): boolean {
  return name.endsWith(".ts") && !name.startsWith("_") && !name.startsWith(".") && !/\.(?:d|test|spec)\.ts$/.test(name);
}

const cache = new Map<string, Promise<Middleware>>();

async function importMiddleware(file: string): Promise<Middleware> {
  const module: unknown = await import(pathToFileURL(file).href);
  const value: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  if (typeof value !== "function") {
    throw new TypeError(
      `${file} must default-export a function, for example \`export default defineMiddleware((ctx) => {})\`.`,
    );
  }
  // Checked to be a function; its signature is the documented contract of Middleware.
  return value as Middleware;
}

/** Imports a middleware file once per process; a failed import is retried on the next request, as for pages. */
function loadMiddleware(file: string): Promise<Middleware> {
  let found = cache.get(file);
  if (found === undefined) {
    found = importMiddleware(file);
    cache.set(file, found);
    found.catch(() => cache.delete(file));
  }
  return found;
}

const throwRedirect = (url: string): never => {
  throw redirect(url);
};
const throwNotFound = (): never => {
  throw notFound();
};

/**
 * What a route passes to {@link runMiddleware}: everything in {@link MiddlewareContext} but the built-ins.
 *
 * @example
 * ```ts
 * const input: MiddlewareInput = { request, url, route, params, ctx, session, headers: new Headers() };
 * ```
 */
export type MiddlewareInput = Omit<MiddlewareContext, "redirect" | "notFound">;

/**
 * Runs middleware files in order and returns the first `Response` one of them returns, or `null` when every one
 * let the request through. All files are imported before the first one runs, so a broken file fails every
 * request it guards rather than some of them.
 *
 * @example
 * ```ts
 * const answer = await runMiddleware([...global, ...entry.middleware], input);
 * if (answer !== null) return answer;
 * ```
 */
export async function runMiddleware(files: readonly string[], input: MiddlewareInput): Promise<Response | null> {
  if (files.length === 0) return null;
  const functions = await Promise.all(files.map(loadMiddleware));
  const context: MiddlewareContext = { ...input, redirect: throwRedirect, notFound: throwNotFound };
  for (const [index, middleware] of functions.entries()) {
    // A span per file when telemetry is on (decision 0728).
    const file = files[index] ?? "";
    const result = await traced("middleware", { "code.file.path": sourceFile(file) }, async () => middleware(context));
    if (result instanceof Response) return result;
  }
  return null;
}

/**
 * Copies `headers` onto `response` where it has no header of the same name, so a route's own headers win.
 * `Set-Cookie` is appended. Returns a new response when the original's headers are immutable.
 *
 * @example
 * ```ts
 * return withHeaders(htmlResponse(html), headers);
 * ```
 */
export function withHeaders(response: Response, headers: Headers): Response {
  if (headers.keys().next().done === true) return response;
  const merged = new Headers(response.headers);
  headers.forEach((value, name) => {
    if (name !== "set-cookie" && !merged.has(name)) merged.set(name, value);
  });
  for (const cookie of headers.getSetCookie()) merged.append("set-cookie", cookie);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: merged });
}
