/**
 * The glue between the Elysia plugin and the file routes of decisions 0210 to 0215: answering a page after its
 * middleware, the JSON answers under `/api`, and the startup checks that tie pages and server routes together.
 * Kept out of `elysia.ts` so the plugin only registers routes.
 */
import { traceRequest } from "../devtools/trace";
import { inFormScope } from "../forms/flash";
import { isForbidden, isUnauthorized } from "../server/forbidden";
import type { PageStyles } from "../server/head";
import { htmlResponse } from "../server/render";
import { STREAM_HEADER } from "../server/stream";
import type { ResolvedContext } from "../session/types";
import { isNotFound } from "../index";
import { API_PREFIX, isApiPath, type ApiTable } from "./api-scan";
import { jsonError } from "./api-route";
import { errorCode, isServerFault } from "./error-code";
import { apiErrorResponse, errorProps } from "./error-page";
import { runMiddleware, withHeaders } from "./middleware";
import { renderEntryOutput } from "./page";
import type { PageLocale } from "./page-info";
import type { PageEntry, PageTable } from "./scan";

/**
 * What a page request brings, as the plugin's route handler has it.
 *
 * @example
 * ```ts
 * const input: PageInput = { request, params, query, context, styles, middleware: [], site: null };
 * ```
 */
export interface PageInput {
  readonly request: Request;
  readonly params: Readonly<Record<string, string | undefined>>;
  readonly query: Readonly<Record<string, unknown>>;
  readonly context: ResolvedContext;
  readonly styles: PageStyles;
  /** The global middleware files, which run before the page's own `_middleware.ts` files. */
  readonly middleware: readonly string[];
  /** `site.url` without a trailing slash, or `null`. */
  readonly site: string | null;
  /** The page's locale and alternates when the config has `i18n` (decision 0294). */
  readonly locale?: PageLocale | null;
  /** Stream the page when it has `@await` blocks still loading (decision 0741). Defaults to `false`. */
  readonly stream?: boolean;
}

/**
 * Answers a page: its middleware (global first, then each directory's, outermost first), then every `@route`
 * and the render (decision 0212). Headers the middleware added are copied onto the page's response.
 *
 * @example
 * ```ts
 * app.get(entry.path, ({ whippet, params, query, request }) => answerPage(entry, { ... }));
 * ```
 */
export function answerPage(entry: PageEntry, input: PageInput): Promise<Response> {
  // Recorded for the DevTools panel under `whippet dev` only (decision 0441); otherwise a plain call.
  const info = { ...entry, request: input.request, route: entry.path, params: input.params, query: input.query };
  return traceRequest(info, () => answerUntraced(entry, input));
}

async function answerUntraced(entry: PageEntry, input: PageInput): Promise<Response> {
  const url = new URL(input.request.url);
  const headers = new Headers();
  const early = await runMiddleware([...input.middleware, ...entry.middleware], {
    request: input.request,
    url,
    route: { kind: "page", path: entry.path },
    params: input.params,
    ctx: input.context,
    session: input.context.session,
    headers,
  });
  if (early !== null) return withHeaders(early, headers);
  // `form.submitted()` in a `@route` reads the request's form cookie and removes it through `headers` (decision 0452).
  const output = await inFormScope(input.request, headers, () =>
    renderEntryOutput(entry, {
      params: input.params,
      query: input.query,
      context: input.context,
      styles: input.styles,
      path: url.pathname,
      site: input.site,
      locale: input.locale ?? null,
      stream: input.stream === true,
    }),
  );
  const response =
    typeof output.body === "string"
      ? htmlResponse(output.body)
      : // Smooth navigation reads a streamed page piece by piece only when it says so (decision 0775).
        new Response(output.body, { headers: { "content-type": "text/html; charset=utf-8", [STREAM_HEADER]: "1" } });
  // What the head loads, announced before the body (decision 0742); a CDN may turn it into 103 Early Hints.
  if (output.links !== "") response.headers.set("link", output.links);
  return withHeaders(response, headers);
}

/**
 * Stops startup when a page would be served under `/api`, where server routes and their JSON errors live.
 *
 * @example
 * ```ts
 * checkPagesOutsideApi(scanPages(pagesDir)); // throws for pages/api/x.whip
 * ```
 */
export function checkPagesOutsideApi(table: PageTable): void {
  const page = table.pages.find((entry) => isApiPath(entry.path));
  if (page !== undefined) {
    throw new Error(
      `whippet: pages: ${page.file}: ${page.path} is under ${API_PREFIX}, which belongs to the server routes in ` +
        `the api directory; move the page or turn it into a server route.`,
    );
  }
}

/**
 * The paths that answer a JSON 404 when no server route matches: `/api` and `/api/*`, unless a route already has
 * that exact path.
 *
 * @example
 * ```ts
 * apiFallbacks(table); // ["/api", "/api/*"]
 * ```
 */
export function apiFallbacks(table: ApiTable): string[] {
  return [API_PREFIX, `${API_PREFIX}/*`].filter((path) => !table.routes.some((route) => route.path === path));
}

/**
 * The JSON answer to an error under `/api` (decision 0213), or `undefined` to keep Elysia's own answer (a
 * validation error of an Elysia route the app added there itself, for example).
 *
 * @example
 * ```ts
 * if (isApiPath(path)) return apiError(error, code, { production, log });
 * ```
 */
export function apiError(
  error: unknown,
  code: unknown,
  options: { readonly production: boolean; readonly log: (error: unknown, id: string) => void },
): Response | undefined {
  if (isForbidden(error)) return jsonError(403, "Forbidden");
  // `requireUser` without a session or a valid API token (decision 0567).
  if (isUnauthorized(error)) return jsonError(401, "Unauthorized", {}, { "www-authenticate": "Bearer" });
  // Elysia's own codes only: a thrown value's own `code` (a DOMException's 23, say) is no reason to answer otherwise.
  const kind = errorCode(error, code);
  if (isNotFound(error) || kind === "NOT_FOUND") return jsonError(404, "Not found");
  if (kind === "PARSE") return jsonError(400, "The body could not be parsed.");
  if (!isServerFault(kind)) return undefined;
  const id = crypto.randomUUID();
  options.log(error, id);
  return apiErrorResponse(errorProps(error, id, options.production));
}
