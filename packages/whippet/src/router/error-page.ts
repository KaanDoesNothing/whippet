/**
 * Server errors (decision 0213): the nearest `error.whip` renders a 500 with `{ status, message, id }` as props, and
 * server routes answer in JSON. In production the message is generic and the details go to the `log` option with
 * the same id; in development the message is the error's own.
 */
import type { PageStyles } from "../server/head";
import { htmlResponse } from "../server/render";
import type { ResolvedContext } from "../session/types";
import { jsonError } from "./api-route";
import { renderEntry } from "./page";
import type { PageLocale } from "./page-info";
import { errorPageFor, type PageTable } from "./scan";

/**
 * The props of an `error.whip` page.
 *
 * @example
 * ```pug
 * @props
 *   status: number
 *   message: string
 *   id: string
 *
 * h1 Something went wrong ({status})
 * p {message}
 * p Error id: {id}
 * ```
 */
export interface ErrorPageProps {
  /** Always 500 for now: the page answers errors that are the server's fault. */
  readonly status: number;
  /** A generic sentence in production; the error's name and message in development. */
  readonly message: string;
  /** The id that `log` received with the error, to find it in the server's logs. */
  readonly id: string;
}

/** What visitors read in production, where details could leak secrets or internals. */
export const GENERIC_MESSAGE = "Something went wrong on our side. Please try again later.";

/**
 * The props for an error: the error's own message only outside production.
 *
 * @example
 * ```ts
 * errorProps(new TypeError("x is undefined"), id, false).message; // "TypeError: x is undefined"
 * ```
 */
export function errorProps(error: unknown, id: string, production: boolean): ErrorPageProps {
  const message = production
    ? GENERIC_MESSAGE
    : error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error);
  return { status: 500, message, id };
}

/**
 * Renders the nearest `error.whip` with its layouts, or returns `null` when there is none or it fails itself (the
 * caller then uses the built-in page, so an error page can never loop). With `i18n`, `localized` gives the path
 * without its locale prefix, which finds the nearest `error.whip`, and the page's locale (decision 0294).
 *
 * @example
 * ```ts
 * const page = await errorPageResponse(table, request, context, styles, props);
 * ```
 */
export async function errorPageResponse(
  table: PageTable,
  request: Request,
  context: ResolvedContext,
  styles: PageStyles,
  props: ErrorPageProps,
  site: string | null,
  localized: { readonly path: string; readonly locale: PageLocale } | null = null,
): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  const entry = errorPageFor(table, localized?.path ?? path);
  if (entry === null) return null;
  try {
    const locale = localized?.locale ?? null;
    const html = await renderEntry(entry, {
      params: {},
      query: {},
      context,
      styles,
      path,
      props: { ...props },
      site,
      locale,
    });
    return htmlResponse(html, props.status);
  } catch {
    return null;
  }
}

/**
 * The JSON answer of a server route to a server error.
 *
 * @example
 * ```ts
 * return apiErrorResponse(errorProps(error, id, production));
 * ```
 */
export function apiErrorResponse(props: ErrorPageProps): Response {
  return jsonError(props.status, props.message, { id: props.id });
}
