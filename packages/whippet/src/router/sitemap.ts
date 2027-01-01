/**
 * `sitemap.xml` (decision 0215): every page without route parameters and every path `prerender.routes` lists, as
 * absolute URLs under `site.url`. The plugin serves it while the app runs; `whippet build` writes the prerendered
 * paths to `dist/public/sitemap.xml` instead, so a static host gets it too. With `i18n`, every page is listed in every
 * locale with `xhtml:link` alternates (decision 0295).
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isExcluded } from "../prerender/run";
import { escape } from "../server/escape";
import type { PageTable } from "./scan";
import type { PrerenderOptions } from "../prerender/options";
import { checkSiteUrl, siteUrl, type SiteOptions } from "./site";
import { i18nOf, type I18nConfig } from "../i18n/config";
import { alternatesOf, localizedRoutes, splitLocale } from "../i18n/routing";

/**
 * The XML of a sitemap for `paths` under `site`. With `i18n`, each URL lists its versions in every locale (and
 * `x-default`) that `paths` contains, as `xhtml:link` alternates.
 *
 * @example
 * ```ts
 * sitemapXml("https://example.com", ["/", "/about"]);
 * // '<?xml version="1.0" encoding="UTF-8"?>\n<urlset ...><url><loc>https://example.com/</loc></url>...'
 * ```
 */
export function sitemapXml(site: string, paths: readonly string[], i18n: I18nConfig | null = null): string {
  const listed = new Set(paths);
  const urls = paths.map((path) => {
    const loc = `<loc>${escape(siteUrl(site, path))}</loc>`;
    if (i18n === null) return `<url>${loc}</url>`;
    // Only versions the sitemap lists itself: an excluded locale must not be announced as an alternate.
    const links = alternatesOf(splitLocale(path, i18n).path, i18n, site)
      .filter((alternate) => listed.has(alternate.path))
      .map(
        (alternate) =>
          `<xhtml:link rel="alternate" hreflang="${escape(alternate.locale)}" href="${escape(siteUrl(site, alternate.path))}"/>`,
      );
    return `<url>${loc}${links.join("")}</url>`;
  });
  const xhtml = i18n === null ? "" : ` xmlns:xhtml="http://www.w3.org/1999/xhtml"`;
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${xhtml}>\n${urls.join("\n")}\n</urlset>\n`
  );
}

/**
 * The paths a sitemap lists: the static pages of `table`, then `extra`, without duplicates or excluded paths.
 *
 * @example
 * ```ts
 * sitemapPaths(table, ["/blog/hello"], ["/login"]); // ["/", "/about", "/blog/hello"]
 * ```
 */
export function sitemapPaths(
  table: PageTable | null,
  extra: readonly string[],
  exclude: readonly string[],
  i18n: I18nConfig | null = null,
): string[] {
  const statics = (table?.pages ?? []).filter((page) => !/[:*]/.test(page.path));
  // A Markdown page with language variants is listed in its languages only (decision 0922).
  const variants = new Map(statics.map((page) => [page.path, page.variants]));
  const paths: string[] = [];
  for (const path of [...statics.map((page) => page.path), ...extra]) {
    if (isExcluded(path, exclude)) continue;
    const page = i18n === null ? null : splitLocale(path, i18n).path;
    const only = page === null ? undefined : variants.get(page);
    const versions =
      i18n === null || page === null
        ? [path]
        : localizedRoutes(page, i18n)
            .filter(([locale]) => only === undefined || only[locale] !== undefined)
            .map(([, at]) => at);
    for (const version of versions) {
      if (!paths.includes(version) && !isExcluded(version, exclude)) paths.push(version);
    }
  }
  return paths;
}

/**
 * Answers `/sitemap.xml` from a list of paths that is computed on the first request and kept (the routes of a
 * running app do not change; `whippet dev` restarts it). A failed computation is retried next time.
 *
 * @example
 * ```ts
 * const serve = sitemapResponder("https://example.com", async () => sitemapPaths(table, [], []));
 * app.get("/sitemap.xml", () => serve());
 * ```
 */
export function sitemapResponder(
  site: string,
  paths: () => Promise<readonly string[]>,
  i18n: I18nConfig | null = null,
): () => Promise<Response> {
  let xml: Promise<string> | null = null;
  return async () => {
    xml ??= paths().then((list) => sitemapXml(site, list, i18n));
    const pending = xml;
    pending.catch(() => {
      if (xml === pending) xml = null;
    });
    return new Response(await pending, { headers: { "content-type": "application/xml; charset=utf-8" } });
  };
}

/**
 * The paths `prerender.routes` lists, calling it when it is a function.
 *
 * @example
 * ```ts
 * await listedRoutes({ routes: ["/blog/hello"] }); // ["/blog/hello"]
 * ```
 */
export async function listedRoutes(prerender: boolean | PrerenderOptions | undefined): Promise<readonly string[]> {
  if (typeof prerender !== "object") return [];
  return typeof prerender.routes === "function" ? await prerender.routes() : (prerender.routes ?? []);
}

/**
 * The `/sitemap.xml` handler of an app, or `null` when it has no pages, no `site.url`, or `sitemap: false`.
 *
 * @example
 * ```ts
 * const sitemap = sitemapHandler(table, { url: "https://example.com" }, undefined);
 * if (sitemap !== null) app.get("/sitemap.xml", sitemap);
 * ```
 */
export function sitemapHandler(
  table: PageTable | null,
  site: SiteOptions | undefined,
  prerender: boolean | PrerenderOptions | undefined,
  i18n: I18nConfig | null = null,
): (() => Promise<Response>) | null {
  if (table === null || site === undefined || site.sitemap === false) return null;
  const exclude = site.sitemap?.exclude ?? [];
  return sitemapResponder(
    checkSiteUrl(site.url),
    async () => sitemapPaths(table, await listedRoutes(prerender), exclude, i18n),
    i18n,
  );
}

/** The `site` option of a config read without the plugin's checks, or `undefined`. */
function siteOf(config: unknown): SiteOptions | undefined {
  const site: unknown = typeof config === "object" && config !== null ? Reflect.get(config, "site") : undefined;
  if (typeof site !== "object" || site === null || typeof Reflect.get(site, "url") !== "string") return undefined;
  // `url` was checked to be a string; `sitemap` is read as documented and `checkSiteUrl` validates the address.
  return site as SiteOptions;
}

/**
 * Writes `sitemap.xml` of the prerendered `paths` into `dir` (the build's `public/`) when the config has `site.url`,
 * unless `sitemap: false` or the project ships its own `public/sitemap.xml`. Returns the file written, or `null`.
 *
 * @example
 * ```ts
 * await writeSitemap(config, "/repo/site/.dist-build/public", result.written);
 * ```
 */
export async function writeSitemap(config: unknown, dir: string, paths: readonly string[]): Promise<string | null> {
  const site = siteOf(config);
  if (site === undefined || site.sitemap === false || paths.length === 0) return null;
  const file = join(dir, "sitemap.xml");
  if (existsSync(file)) return null;
  const exclude = site.sitemap?.exclude ?? [];
  const listed = paths.filter((path) => !isExcluded(path, exclude));
  await mkdir(dir, { recursive: true });
  await writeFile(file, sitemapXml(checkSiteUrl(site.url), listed, i18nOf(config)));
  return file;
}
