/**
 * Language detection for `/` (decision 0291): the `Accept-Language` header matched against the site's locales, and
 * the crawler check that turns detection off for search engines, which must see every locale at its own URL.
 */

/**
 * The visitor's preferred locale among `locales`, by `Accept-Language` quality: an exact tag first (`de-AT`), then
 * the language alone (`de-AT` matches `de`, `de` matches `de-AT`). `null` when nothing matches or the header is
 * missing.
 *
 * @example
 * ```ts
 * negotiateLocale("fr-CH, de;q=0.8, en;q=0.5", ["en", "de"]); // "de"
 * negotiateLocale(null, ["en", "de"]); // null
 * ```
 */
export function negotiateLocale(header: string | null, locales: readonly string[]): string | null {
  if (header === null) return null;
  const ranges = header
    .split(",")
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((param) => /^\s*q=([01](?:\.\d{0,3})?)\s*$/.exec(param)?.[1]).find((v) => v !== undefined);
      return { tag: tag.trim().toLowerCase(), q: q === undefined ? 1 : Number(q), index };
    })
    .filter((range) => range.tag !== "" && range.tag !== "*" && range.q > 0)
    // Higher quality first; equal qualities keep the header's order.
    .sort((a, b) => b.q - a.q || a.index - b.index);
  for (const range of ranges) {
    const exact = locales.find((locale) => locale.toLowerCase() === range.tag);
    if (exact !== undefined) return exact;
    const language = range.tag.split("-")[0] ?? "";
    const close = locales.find((locale) => (locale.toLowerCase().split("-")[0] ?? "") === language);
    if (close !== undefined) return close;
  }
  return null;
}

/** Crawlers and link-preview fetchers by their `User-Agent`; they must get the page at the URL they asked for. */
const CRAWLER = /bot\b|crawl|spider|slurp|facebookexternalhit|embedly|preview|lighthouse|headless/i;

/**
 * Whether a request comes from a crawler or a link-preview fetcher, which `detect` never redirects.
 *
 * @example
 * ```ts
 * isCrawler("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"); // true
 * ```
 */
export function isCrawler(userAgent: string | null): boolean {
  return userAgent !== null && CRAWLER.test(userAgent);
}
