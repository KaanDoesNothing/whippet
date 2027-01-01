/**
 * Localized file routes (decision 0291): the plugin registers every page once per locale and answers each through
 * {@link answerLocalizedPage}, which handles the `detect` redirect of `/`, the cookie of an explicit choice and the
 * page's `locale` and `alternates`, and runs the page with its locale current, so `t()` works in middleware,
 * `@route` loads and templates.
 */
import { answerPage, type PageInput } from "../router/file-routes";
import type { PageLocale } from "../router/page-info";
import { missingLocale } from "../router/page";
import type { PageEntry } from "../router/scan";
import type { I18n } from "./request";
import { DETECT_VARY, localeChoice, redirectToLocale, rootRedirect } from "./request";
import { alternatesOf, splitLocale } from "./routing";

/**
 * The locale of a request path and the page path inside it, with the page's alternates: what a 404 or error page
 * of that path renders with.
 *
 * @example
 * ```ts
 * localeOfPath("/de/about", i18n.config, null); // { path: "/about", locale: { locale: "de", alternates: [...] } }
 * ```
 */
export function localeOfPath(
  pathname: string,
  config: I18n["config"],
  site: string | null,
): { readonly path: string; readonly locale: PageLocale } {
  const split = splitLocale(pathname, config);
  return { path: split.path, locale: { locale: split.locale, alternates: alternatesOf(split.path, config, site) } };
}

/**
 * Answers a page registered for `locale`: `/` may redirect to the visitor's language first (`detect`, or always
 * under `prefix`), then the page renders with `locale` current and the cookie of a switch is set.
 *
 * @example
 * ```ts
 * app.get("/de/about", ({ whippet, params, query, request }) =>
 *   answerLocalizedPage(entry, { request, params, query, context: whippet, ... }, i18n, "de"));
 * ```
 */
export async function answerLocalizedPage(
  entry: PageEntry,
  input: PageInput,
  i18n: I18n,
  locale: string,
): Promise<Response> {
  const { config } = i18n;
  const split = splitLocale(new URL(input.request.url).pathname, config);
  const atRoot = split.path === "/" && !split.prefixed;
  if (atRoot) {
    const location = rootRedirect(input.request, config);
    if (location !== null) return redirectToLocale(location);
  }
  const alternates = alternatesOf(split.path, config, input.site);
  // A Markdown page with language variants renders the file of the request's locale, and only exists in the
  // locales that have one (decision 0922).
  const variants = entry.variants;
  const file = variants === undefined ? entry.file : variants[locale];
  if (file === undefined) throw missingLocale();
  const pageLocale: PageLocale =
    variants === undefined
      ? { locale, alternates }
      : { locale, alternates, available: config.locales.filter((code) => variants[code] !== undefined) };
  const page = file === entry.file ? entry : { ...entry, file };
  const response = await i18n.run(locale, () => answerPage(page, { ...input, locale: pageLocale }));
  const cookie = localeChoice(input.request, locale, config);
  if (cookie !== null) response.headers.append("set-cookie", cookie);
  // The same URL answers a redirect for some visitors, so caches must keep the answers apart.
  if (atRoot && config.detect) response.headers.append("vary", DETECT_VARY);
  return response;
}

/**
 * The answer to `/` under the `prefix` strategy, where no page lives: a redirect to the visitor's locale with
 * `detect`, else to the default locale.
 *
 * @example
 * ```ts
 * app.get("/", ({ request }) => rootResponse(request, i18n));
 * ```
 */
export function rootResponse(request: Request, i18n: I18n): Response {
  // Under `prefix`, rootRedirect always finds a target.
  return redirectToLocale(rootRedirect(request, i18n.config) ?? `/${i18n.config.defaultLocale}`);
}
