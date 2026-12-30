/**
 * The `i18n` option (decision 0290): which locales a site has, which one is the default, how URLs carry the locale
 * and where the message catalogs live. Checked once at startup, like `site.url`, so a typo stops the server.
 */

/**
 * How URLs carry the locale. `prefix_except_default` serves the default locale without a prefix (`/about`) and the
 * others under one (`/de/about`); `prefix` puts every locale under a prefix and redirects `/`.
 *
 * @example
 * ```ts
 * const strategy: I18nStrategy = "prefix_except_default";
 * ```
 */
export type I18nStrategy = "prefix_except_default" | "prefix";

/**
 * The `i18n` option of `whippet.config.ts`.
 *
 * @example
 * ```ts
 * const i18n: I18nOptions = { locales: ["en", "de"], defaultLocale: "en", detect: true };
 * ```
 */
export interface I18nOptions {
  /** The site's locales as BCP 47 tags (`"en"`, `"de"`, `"pt-BR"`). Each one is also its URL prefix. */
  readonly locales: readonly string[];
  /** The locale of unprefixed URLs and the fallback for missing messages. One of `locales`. */
  readonly defaultLocale: string;
  /** How URLs carry the locale. Defaults to `"prefix_except_default"`. */
  readonly strategy?: I18nStrategy;
  /**
   * The directory of the message catalogs, `<locale>.json` or `<locale>.ts` (default export) per locale. Defaults
   * to `"./app/locales"`, relative to `root`. `whippet build` bundles the catalogs of `app/locales`.
   */
  readonly messages?: string;
  /**
   * Redirects `/` to the visitor's language, from a cookie set when they switch languages or else from
   * `Accept-Language`. Off by default; never for crawlers.
   */
  readonly detect?: boolean;
}

/**
 * The checked `i18n` option, with its defaults filled in.
 *
 * @example
 * ```ts
 * const config: I18nConfig = checkI18n({ locales: ["en", "de"], defaultLocale: "en" });
 * config.strategy; // "prefix_except_default"
 * ```
 */
export interface I18nConfig {
  readonly locales: readonly string[];
  readonly defaultLocale: string;
  readonly strategy: I18nStrategy;
  readonly messages: string;
  readonly detect: boolean;
}

/** The catalog directory when the config names none. */
export const DEFAULT_MESSAGES_DIR = "app/locales";

/** The cookie that remembers a visitor's explicit choice of language (decision 0291). */
export const LOCALE_COOKIE = "whippet_locale";

/** A BCP 47 tag of the shape the URL prefix allows: a language, then optional script, region or variant parts. */
const TAG = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

function fail(message: string): never {
  throw new Error(`whippet({ i18n }): ${message}`);
}

/**
 * Checks the `i18n` option at startup and fills in its defaults.
 *
 * @example
 * ```ts
 * checkI18n({ locales: ["en", "de"], defaultLocale: "fr" }); // throws: "fr" is not one of the locales
 * ```
 */
export function checkI18n(options: I18nOptions): I18nConfig {
  const locales = [...options.locales];
  if (locales.length === 0) fail('`locales` needs at least one locale, such as ["en"].');
  for (const locale of locales) {
    if (!TAG.test(locale)) {
      fail(`${JSON.stringify(locale)} is not a locale tag such as "en" or "pt-BR" (lowercase language first).`);
    }
  }
  const lower = locales.map((locale) => locale.toLowerCase());
  const repeated = lower.find((locale, i) => lower.indexOf(locale) !== i);
  if (repeated !== undefined) fail(`${JSON.stringify(repeated)} is listed twice in \`locales\`.`);
  if (!locales.includes(options.defaultLocale)) {
    fail(
      `\`defaultLocale\` ${JSON.stringify(options.defaultLocale)} must be one of the locales: ${locales.join(", ")}.`,
    );
  }
  // Typed loosely, because a JavaScript config can pass anything.
  const strategy: unknown = options.strategy ?? "prefix_except_default";
  if (strategy !== "prefix_except_default" && strategy !== "prefix") {
    fail(`\`strategy\` must be "prefix_except_default" or "prefix", not ${JSON.stringify(strategy)}.`);
  }
  return {
    locales,
    defaultLocale: options.defaultLocale,
    strategy,
    messages: options.messages ?? DEFAULT_MESSAGES_DIR,
    detect: options.detect ?? false,
  };
}

/**
 * The `i18n` option of a config read without the plugin's checks (the build and the prerender pass read the
 * config before an app exists), checked, or `null` when the config has none.
 *
 * @example
 * ```ts
 * i18nOf({ secret, i18n: { locales: ["en", "de"], defaultLocale: "en" } })?.locales; // ["en", "de"]
 * ```
 */
export function i18nOf(config: unknown): I18nConfig | null {
  const value: unknown = typeof config === "object" && config !== null ? Reflect.get(config, "i18n") : undefined;
  if (value === undefined) return null;
  if (typeof value !== "object" || value === null) fail('must be an object such as { locales: ["en"], ... }.');
  const locales: unknown = Reflect.get(value, "locales");
  const defaultLocale: unknown = Reflect.get(value, "defaultLocale");
  if (!Array.isArray(locales) || !locales.every((locale) => typeof locale === "string")) {
    fail("`locales` must be an array of locale tags.");
  }
  if (typeof defaultLocale !== "string") fail("`defaultLocale` must be a string.");
  // `locales` and `defaultLocale` were checked above; the optional fields are checked by checkI18n.
  return checkI18n(value as I18nOptions);
}
