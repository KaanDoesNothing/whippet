/**
 * `whippet-lang/i18n` (decisions 0290 to 0299): `t()` for messages, `locale()` and `localePath()` for links, read in
 * templates through a plain `@import`. They read the locale of the request being answered, which the Elysia plugin
 * sets from the URL (`/de/about` is German) when the config has `i18n`.
 */
import { currentLocale, type LocaleState } from "./context";
import { formatParts, type MessageParams } from "./format";
import { localizePath } from "./routing";

export type { I18nOptions, I18nStrategy } from "./config";
export type { MessageParams } from "./format";
export type { PageAlternate } from "./routing";

/**
 * Registers the app's message catalog type, so `t()` accepts only keys that exist in it and `whippet check` reports
 * a typo. Applications augment it with the default locale's catalog; without that, any string is a key.
 *
 * @example
 * ```ts
 * // app/i18n.ts
 * import type en from "./locales/en.json";
 *
 * declare module "whippet-lang/i18n" {
 *   interface Register {
 *     messages: typeof en;
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- empty on purpose: applications fill it through declaration merging.
export interface Register {}

/** The dotted keys of the string leaves of a nested catalog type. */
type Leaves<T, Prefix extends string> = {
  [Key in keyof T & string]: T[Key] extends string
    ? `${Prefix}${Key}`
    : T[Key] extends object
      ? Leaves<T[Key], `${Prefix}${Key}.`>
      : never;
}[keyof T & string];

/**
 * A key of the registered catalog (`"home.title"`), or any string while the app registers none.
 *
 * @example
 * ```ts
 * const key: MessageKey = "nav.about";
 * ```
 */
export type MessageKey = Register extends { readonly messages: infer Messages } ? Leaves<Messages, ""> : string;

function state(caller: string): LocaleState {
  const found = currentLocale();
  if (found === undefined) {
    throw new Error(
      `${caller} reads the locale of the request being answered: call it while a page renders in an app whose ` +
        `config has \`i18n\`.`,
    );
  }
  return found;
}

/**
 * The message `key` in the current request's locale, with `params` interpolated (`{name}`, ICU-lite `plural` and
 * `select`). A key the locale lacks comes from the default locale, and a key neither has is returned as it is. The
 * result is text: templates escape it like any other value.
 *
 * @example
 * ```pug
 * @import
 *   import { t } from "whippet-lang/i18n"
 *
 * h1 {t("home.title")}
 * p {t("cart.items", { count: items.length })}
 * ```
 */
export function t(key: MessageKey, params: MessageParams = {}): string {
  const current = state("t()");
  const parts = current.messages.get(key);
  if (parts !== undefined) return formatParts(parts, params, current.locale);
  const fallback = current.fallback.get(key);
  return fallback === undefined ? key : formatParts(fallback, params, current.config.defaultLocale);
}

/**
 * {@link t} under a name that a `@route` load can reach: there `t` is Elysia's schema builder (decision 0110), so a
 * page that translates its `title` or `description` imports this one for its loads (decision 0293).
 *
 * @example
 * ```pug
 * @import { t, translate } from "whippet-lang/i18n"
 *
 * @route
 *   load title = translate("about.title")
 *
 * h1 {t("about.title")}
 * ```
 */
export const translate: typeof t = t;

/**
 * The current request's locale, for `html(lang=...)`, dates and numbers.
 *
 * @example
 * ```ts
 * new Intl.DateTimeFormat(locale()).format(post.date);
 * ```
 */
export function locale(): string {
  return state("locale()").locale;
}

/**
 * The site's locales, in config order, for a locale switcher.
 *
 * @example
 * ```pug
 * @for code in locales()
 *   a(href=localePath(page.path, code)) {code}
 * ```
 */
export function locales(): readonly string[] {
  return state("locales()").config.locales;
}

/**
 * The URL of `path` in `locale` (default: the current locale). `path` may already carry a locale prefix, so a
 * switcher passes `page.path`. A query string and fragment are kept; other URLs are returned unchanged.
 *
 * @example
 * ```pug
 * a(href=localePath("/about")) {t("nav.about")}
 * a(href=localePath(page.path, "de") hreflang="de" lang="de") Deutsch
 * ```
 */
export function localePath(path: string, target?: string): string {
  const current = state("localePath()");
  return localizePath(path, target ?? current.locale, current.config);
}
