/**
 * Locale routing (decision 0291): every page is served once per locale without duplicating files. A request path
 * splits into its locale and the page path; a page path and a locale give the URL of that page in that locale.
 */
import { siteUrl } from "../router/site";
import type { I18nConfig } from "./config";

/**
 * A request path split into its locale and the path of the page inside that locale.
 *
 * @example
 * ```ts
 * const split: LocalePath = { locale: "de", path: "/about", prefixed: true };
 * ```
 */
export interface LocalePath {
  readonly locale: string;
  /** The path without the locale prefix: `/about` for `/de/about`, `/` for `/de`. */
  readonly path: string;
  /** Whether the request path carried a locale prefix. */
  readonly prefixed: boolean;
}

/**
 * Another locale's version of a page, for `hreflang` links and the sitemap.
 *
 * @example
 * ```ts
 * const alternate: PageAlternate = { locale: "de", path: "/de/about", url: "https://example.com/de/about" };
 * ```
 */
export interface PageAlternate {
  /** The locale tag, or `"x-default"` for the version shown to visitors whose language the site does not have. */
  readonly locale: string;
  /** The URL path of that version. */
  readonly path: string;
  /** Its absolute URL under `site.url`; `null` without `site.url`. */
  readonly url: string | null;
}

/**
 * Splits a request path into its locale and page path. A path without a known locale prefix belongs to the default
 * locale; `prefixed` tells whether that is a valid URL under the `prefix` strategy (it is not).
 *
 * @example
 * ```ts
 * splitLocale("/de/about", config); // { locale: "de", path: "/about", prefixed: true }
 * splitLocale("/about", config); // { locale: "en", path: "/about", prefixed: false }
 * ```
 */
export function splitLocale(pathname: string, config: I18nConfig): LocalePath {
  const end = pathname.indexOf("/", 1);
  const first = end === -1 ? pathname.slice(1) : pathname.slice(1, end);
  const locale = config.locales.find((candidate) => candidate === first);
  if (locale === undefined) return { locale: config.defaultLocale, path: pathname, prefixed: false };
  const rest = end === -1 ? "/" : pathname.slice(end);
  return { locale, path: rest === "" ? "/" : rest, prefixed: true };
}

/**
 * The URL prefix of a locale: `""` for the default locale under `prefix_except_default`, else `/<locale>`.
 *
 * @example
 * ```ts
 * localePrefix("de", config); // "/de"
 * ```
 */
export function localePrefix(locale: string, config: I18nConfig): string {
  return config.strategy === "prefix_except_default" && locale === config.defaultLocale ? "" : `/${locale}`;
}

/**
 * The URL path of `path` in `locale`. `path` is a page path without a locale prefix; a query or fragment is kept.
 * A path that already carries a locale prefix is moved to `locale`, so a locale switcher can pass the current path.
 *
 * @example
 * ```ts
 * localizePath("/about", "de", config); // "/de/about"
 * localizePath("/", "de", config); // "/de"
 * localizePath("/de/about?x=1", "en", config); // "/about?x=1"
 * ```
 */
export function localizePath(path: string, locale: string, config: I18nConfig): string {
  if (!config.locales.includes(locale)) {
    throw new Error(`localePath: ${JSON.stringify(locale)} is not one of the locales: ${config.locales.join(", ")}.`);
  }
  // Only site paths are localized; a URL with a scheme, `//host` or a relative path is returned as it is.
  if (!path.startsWith("/") || path.startsWith("//")) return path;
  const at = path.search(/[?#]/);
  const pathname = at === -1 ? path : path.slice(0, at);
  const tail = at === -1 ? "" : path.slice(at);
  const page = splitLocale(pathname, config).path;
  const prefix = localePrefix(locale, config);
  if (prefix === "") return page + tail;
  return (page === "/" ? prefix : prefix + page) + tail;
}

/**
 * The Elysia paths a page is registered under, one per locale, in the order of `locales`.
 *
 * @example
 * ```ts
 * localizedRoutes("/users/:id", config); // [["en", "/users/:id"], ["de", "/de/users/:id"]]
 * ```
 */
export function localizedRoutes(path: string, config: I18nConfig): (readonly [string, string])[] {
  return config.locales.map((locale) => [locale, localizePath(path, locale, config)] as const);
}

/**
 * Every locale's version of a page path, then `x-default` (the default locale's version), with absolute URLs when
 * `site` is set.
 *
 * @example
 * ```ts
 * alternatesOf("/about", config, "https://example.com").map((a) => a.path); // ["/about", "/de/about", "/about"]
 * ```
 */
export function alternatesOf(path: string, config: I18nConfig, site: string | null): PageAlternate[] {
  const of = (locale: string, tag: string): PageAlternate => {
    const localized = localizePath(path, locale, config);
    return { locale: tag, path: localized, url: site === null ? null : siteUrl(site, localized) };
  };
  return [...config.locales.map((locale) => of(locale, locale)), of(config.defaultLocale, "x-default")];
}

/**
 * Stops startup when a page directory or file is named like a locale (`pages/de/...`): its URLs would collide with
 * the localized URLs of the other pages.
 *
 * @example
 * ```ts
 * checkNoLocaleDirectory(["/", "/de/about"], config); // throws
 * ```
 */
export function checkNoLocaleDirectory(paths: readonly string[], config: I18nConfig): void {
  for (const path of paths) {
    const split = splitLocale(path, config);
    if (split.prefixed) {
      throw new Error(
        `whippet({ i18n }): the page ${path} starts with the locale "${split.locale}", whose URLs are generated ` +
          `from the other pages; rename the "${split.locale}" folder or file.`,
      );
    }
  }
}
