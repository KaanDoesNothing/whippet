/**
 * The request side of i18n (decision 0291): which locale a request is in, the `detect` redirect of `/`, and the
 * cookie that remembers a visitor's explicit choice. The plugin calls it; templates read the result through
 * `whippet-lang/i18n`.
 */
import { resolve } from "node:path";
import { checkI18n, LOCALE_COOKIE, type I18nConfig, type I18nOptions } from "./config";
import { withLocale, type LocaleState } from "./context";
import { catalogLoader } from "./messages";
import { layeredDirs } from "../modules/layer-dirs";
import { isCrawler, negotiateLocale } from "./negotiate";
import { localizePath, splitLocale } from "./routing";

/**
 * The i18n part of one app: its checked config and its catalogs.
 *
 * @example
 * ```ts
 * const i18n = createI18n({ locales: ["en", "de"], defaultLocale: "en" }, "/repo/site");
 * const html = await i18n.run("de", () => renderEntry(entry, request));
 * ```
 */
export interface I18n {
  readonly config: I18nConfig;
  /** Runs `fn` with `locale` as the current locale, after loading its catalog and the default one. */
  readonly run: <T>(locale: string, fn: () => Promise<T>) => Promise<T>;
}

/**
 * Checks the `i18n` option and creates the app's catalog loader. Throws at startup for an invalid option.
 *
 * @example
 * ```ts
 * const i18n = createI18n(options.i18n, root);
 * ```
 */
export function createI18n(options: I18nOptions, root: string): I18n {
  const config = checkI18n(options);
  // With the catalogs of the layers the project extends, the project winning key by key (decision 0484).
  const load = catalogLoader(layeredDirs(root, resolve(root, config.messages)));
  const stateOf = async (locale: string): Promise<LocaleState> => {
    const [messages, fallback] = await Promise.all([load(locale), load(config.defaultLocale)]);
    return { locale, config, messages, fallback };
  };
  return { config, run: async (locale, fn) => withLocale(await stateOf(locale), fn) };
}

/** The value of one cookie in a `Cookie` header, or `null`. */
function cookieValue(header: string | null, name: string): string | null {
  for (const pair of (header ?? "").split(";")) {
    const at = pair.indexOf("=");
    if (at !== -1 && pair.slice(0, at).trim() === name) return pair.slice(at + 1).trim();
  }
  return null;
}

/**
 * The locale a visitor chose before, from the cookie, when it names one of the site's locales.
 *
 * @example
 * ```ts
 * rememberedLocale(new Request(url, { headers: { cookie: "whippet_locale=de" } }), config); // "de"
 * ```
 */
export function rememberedLocale(request: Request, config: I18nConfig): string | null {
  const value = cookieValue(request.headers.get("cookie"), LOCALE_COOKIE);
  return config.locales.find((locale) => locale === value) ?? null;
}

/** The headers that make a cache keep one copy of `/` per language. */
export const DETECT_VARY = "Accept-Language, Cookie";

/**
 * Where `/` sends a visitor, or `null` to serve the default locale's home page. Under `prefix` there is no page at
 * `/`, so it always redirects: with `detect` to the remembered or negotiated locale, else to the default. Under
 * `prefix_except_default` it redirects only with `detect`, and only to a locale other than the default. Crawlers
 * are never sent by their language, so they see the URL they asked for (or the default locale).
 *
 * @example
 * ```ts
 * rootRedirect(new Request("http://x/", { headers: { "accept-language": "de" } }), config); // "/de"
 * ```
 */
export function rootRedirect(request: Request, config: I18nConfig): string | null {
  const url = new URL(request.url);
  const detected =
    config.detect && !isCrawler(request.headers.get("user-agent"))
      ? (rememberedLocale(request, config) ?? negotiateLocale(request.headers.get("accept-language"), config.locales))
      : null;
  const target = detected ?? (config.strategy === "prefix" ? config.defaultLocale : null);
  if (target === null || (config.strategy === "prefix_except_default" && target === config.defaultLocale)) return null;
  return localizePath("/", target, config) + url.search;
}

/**
 * The answer to `/` when it redirects: a `302`, because the target depends on the visitor, with `Vary` so caches
 * keep one answer per language.
 *
 * @example
 * ```ts
 * const location = rootRedirect(request, config);
 * if (location !== null) return redirectToLocale(location);
 * ```
 */
export function redirectToLocale(location: string): Response {
  return new Response(null, { status: 302, headers: { location, vary: DETECT_VARY } });
}

/**
 * The `Set-Cookie` value that remembers `locale`, when the visitor has just switched to it: `detect` is on, the
 * request is a navigation from another page of the same site (its `Referer` has this host) in another locale, and
 * the cookie does not already say so. Arriving from a search engine at `/de/...` is not a choice; clicking a
 * locale switcher is. `null` otherwise.
 *
 * @example
 * ```ts
 * const cookie = localeChoice(request, "de", config);
 * if (cookie !== null) headers.append("set-cookie", cookie);
 * ```
 */
export function localeChoice(request: Request, locale: string, config: I18nConfig): string | null {
  if (!config.detect || rememberedLocale(request, config) === locale) return null;
  const referer = URL.parse(request.headers.get("referer") ?? "");
  const host = request.headers.get("host") ?? new URL(request.url).host;
  if (referer?.host !== host) return null;
  if (splitLocale(referer.pathname, config).locale === locale) return null;
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  // A year, like most language preferences; readable by no script because nothing in the browser needs it.
  return `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${secure}`;
}

/**
 * The locale of a request that is not a page, such as a live component's action: the locale of the page it came
 * from (its `Referer`), else the remembered one, else the default.
 *
 * @example
 * ```ts
 * await i18n.run(refererLocale(request, i18n.config), () => handleAction(...));
 * ```
 */
export function refererLocale(request: Request, config: I18nConfig): string {
  const referer = URL.parse(request.headers.get("referer") ?? "");
  if (referer !== null) {
    const split = splitLocale(referer.pathname, config);
    if (split.prefixed) return split.locale;
    if (config.strategy === "prefix_except_default") return config.defaultLocale;
  }
  return rememberedLocale(request, config) ?? config.defaultLocale;
}
