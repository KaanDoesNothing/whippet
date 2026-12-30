/**
 * What the server tells the navigation script about the page (decision 0311): the build that rendered it and the
 * options of `whippet({ navigation })`. It travels in one `<meta name="whippet-navigation">` tag written by
 * `@whippetHead`, so the browser needs no configuration, and a fetched page that lacks the tag (one served
 * without Whippet, or with navigation off) is loaded fully.
 *
 * This module is shared by the server (to write the tag) and the browser (to read it), so it holds data only.
 */

/** The name of the meta tag that carries the settings. */
export const SETTINGS_META = "whippet-navigation";

/** When links are fetched before they are clicked. */
export type PrefetchMode = "hover" | "viewport" | false;

/**
 * The navigation settings of a page, as the browser reads them.
 *
 * @example
 * ```ts
 * const settings: NavigationSettings = { build: "3f9a", prefetch: "hover", progress: true, cache: 10 };
 * ```
 */
export interface NavigationSettings {
  /** The build id (decision 0181). A page of another build is loaded fully. */
  readonly build: string;
  /** `"hover"`: on hover or focus; `"viewport"`: also every link that scrolls into view; `false`: only links marked `data-prefetch`. */
  readonly prefetch: PrefetchMode;
  /** Show the progress bar when a page takes longer than 150 ms. */
  readonly progress: boolean;
  /** How many pages the back/forward and prefetch caches keep; `0` turns both off. */
  readonly cache: number;
}

/** The most pages a cache may keep; each one is a whole page. */
export const MAX_CACHE = 50;

const isPrefetch = (value: unknown): value is PrefetchMode =>
  value === "hover" || value === "viewport" || value === false;

/**
 * Reads the settings from the meta tag's `content`, or returns `null` when it is missing or malformed, in which
 * case the page is treated as one served without Whippet.
 *
 * @example
 * ```ts
 * parseSettings('{"build":"b1","prefetch":"hover","progress":true,"cache":10}'); // { build: "b1", ... }
 * parseSettings("nonsense"); // null
 * ```
 */
export function parseSettings(content: string | null | undefined): NavigationSettings | null {
  if (content === null || content === undefined) return null;
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const build: unknown = Reflect.get(value, "build");
  const prefetch: unknown = Reflect.get(value, "prefetch");
  const progress: unknown = Reflect.get(value, "progress");
  const cache: unknown = Reflect.get(value, "cache");
  if (typeof build !== "string" || build === "" || !isPrefetch(prefetch) || typeof progress !== "boolean") return null;
  if (typeof cache !== "number" || !Number.isInteger(cache) || cache < 0 || cache > MAX_CACHE) return null;
  return { build, prefetch, progress, cache };
}

/**
 * The meta tag for `settings`, ready for the head. The JSON is escaped for a double-quoted attribute.
 *
 * @example
 * ```ts
 * settingsTag({ build: "b1", prefetch: "hover", progress: true, cache: 10 });
 * // '<meta name="whippet-navigation" content="{&quot;build&quot;:&quot;b1&quot;,...}">'
 * ```
 */
export function settingsTag(settings: NavigationSettings): string {
  const json = JSON.stringify(settings)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return `<meta name="${SETTINGS_META}" content="${json}">`;
}
