/**
 * The `site` option (decisions 0214 and 0215): the public address of a site, which canonical links, `og:url` and
 * `sitemap.xml` need because a server behind a proxy cannot know it from the request.
 */
import type { RobotsOptions } from "./robots";

/**
 * The `site` option of `whippet.config.ts`.
 *
 * @example
 * ```ts
 * const site: SiteOptions = { url: "https://example.com", sitemap: { exclude: ["/login", "/users/me"] } };
 * ```
 */
export interface SiteOptions {
  /** The site's public origin, `http` or `https`, optionally with a base path: `"https://example.com"`. */
  readonly url: string;
  /**
   * `/sitemap.xml`, on by default once `url` is set: `false` turns it off, `exclude` leaves paths out (a final `*`
   * matches the rest of the path, as in `prerender.exclude`).
   */
  readonly sitemap?: false | { readonly exclude?: readonly string[] };
  /**
   * `/robots.txt` (decision 0468): `true` allows every crawler everything, or `{ rules, sitemap, indexable }`.
   * Outside production it disallows everything and responses carry `X-Robots-Tag: noindex`. Off by default; a
   * `public/robots.txt` always wins.
   */
  readonly robots?: RobotsOptions;
}

/**
 * Checks `site.url` at startup and returns it without a trailing slash.
 *
 * @example
 * ```ts
 * checkSiteUrl("https://example.com/"); // "https://example.com"
 * ```
 */
export function checkSiteUrl(url: string): string {
  const parsed = URL.parse(url);
  if (
    parsed === null ||
    (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    parsed.username !== "" ||
    parsed.password !== ""
  ) {
    throw new Error(`whippet: site.url: ${JSON.stringify(url)} must be an http(s) URL such as "https://example.com".`);
  }
  return parsed.href.replace(/\/+$/, "");
}

/**
 * The absolute URL of a path of the site.
 *
 * @example
 * ```ts
 * siteUrl("https://example.com", "/about"); // "https://example.com/about"
 * siteUrl("https://example.com", "/"); // "https://example.com/"
 * ```
 */
export function siteUrl(site: string, path: string): string {
  return `${site.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}
