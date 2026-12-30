/**
 * The `prerender` option of `whippet.config.ts` (decision 0165). Types only.
 */

/**
 * What `whippet build` prerenders besides every page without route parameters.
 *
 * @example
 * ```ts
 * const prerender: PrerenderOptions = {
 *   routes: async () => (await content("blog")).map((post) => `/blog/${post.slug}`),
 *   exclude: ["/admin/*"],
 * };
 * ```
 */
export interface PrerenderOptions {
  /**
   * More paths to prerender, typically pages with parameters such as `/blog/:slug`. A function runs once per
   * build, inside the built app, so it may call `content()`.
   */
  readonly routes?: readonly string[] | (() => readonly string[] | Promise<readonly string[]>);
  /**
   * Follows the links of every prerendered page to other pages of the site and prerenders them too.
   * Defaults to `true`.
   */
  readonly crawl?: boolean;
  /** Paths never prerendered. A final `*` matches the rest of the path: `"/admin/*"`. */
  readonly exclude?: readonly string[];
}
