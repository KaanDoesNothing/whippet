import { locale } from "whippet-lang/i18n";

/**
 * A publication date in the visitor's language, in UTC so a date from frontmatter never moves a day.
 *
 * @example
 * ```ts
 * formatDate(new Date("2026-11-28")); // "28 November 2026" in English, "28 novembre 2026" in French
 * ```
 */
export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat(locale() === "en" ? "en-GB" : locale(), { dateStyle: "long", timeZone: "UTC" }).format(
    date,
  );
}
