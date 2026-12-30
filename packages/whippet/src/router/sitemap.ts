/**
 * `sitemap.xml` (decision 0215): every page without route parameters and every path `prerender.routes` lists, as
 * absolute URLs under `site.url`. The plugin serves it while the app runs; `whippet build` writes the prerendered
 * paths to `dist/public/sitemap.xml` instead, so a static host gets it too.
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isExcluded } from "../prerender/run";
import { escape } from "../server/escape";
import type { PageTable } from "./scan";
import type { PrerenderOptions } from "../prerender/options";
import { checkSiteUrl, siteUrl, type SiteOptions } from "./site";

/**
 * The XML of a sitemap for `paths` under `site`.
 *
 * @example
 * ```ts
 * sitemapXml("https://example.com", ["/", "/about"]);
 * // '<?xml version="1.0" encoding="UTF-8"?>\n<urlset ...><url><loc>https://example.com/</loc></url>...'
 * ```
 */
export function sitemapXml(site: string, paths: readonly string[]): string {
  const urls = paths.map((path) => `<url><loc>${escape(siteUrl(site, path))}</loc></url>`);
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`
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
export function sitemapPaths(table: PageTable | null, extra: readonly string[], exclude: readonly string[]): string[] {
  const statics = (table?.pages ?? []).map((page) => page.path).filter((path) => !/[:*]/.test(path));
  const paths: string[] = [];
  for (const path of [...statics, ...extra]) {
    if (!paths.includes(path) && !isExcluded(path, exclude)) paths.push(path);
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
export function sitemapResponder(site: string, paths: () => Promise<readonly string[]>): () => Promise<Response> {
  let xml: Promise<string> | null = null;
  return async () => {
    xml ??= paths().then((list) => sitemapXml(site, list));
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
): (() => Promise<Response>) | null {
  if (table === null || site === undefined || site.sitemap === false) return null;
  const exclude = site.sitemap?.exclude ?? [];
  return sitemapResponder(checkSiteUrl(site.url), async () =>
    sitemapPaths(table, await listedRoutes(prerender), exclude),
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
  await writeFile(file, sitemapXml(checkSiteUrl(site.url), listed));
  return file;
}
