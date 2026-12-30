/**
 * What a page tells its layouts (decision 0161): a title, the URL path and, for Markdown pages, the frontmatter
 * and headings. Layouts receive it as their one prop, `page`, so a layout can fill `<title>`, mark the current
 * link or print a table of contents without a page-to-layout channel of its own. Decision 0214 adds the
 * description, preview image and canonical URL; decision 0294 the locale and its alternates.
 */
import type { PageAlternate } from "../i18n/routing";
import { siteUrl } from "./site";

/**
 * A heading of a Markdown page. The same shape as the compiler's `MarkdownHeading`, written out so this module,
 * which the public types reach, does not pull the compiler (and Bun's Markdown types) into an app's type check.
 */
export interface PageHeading {
  /** 1 for `#`, up to 6. */
  readonly depth: number;
  readonly text: string;
  readonly id: string;
}

/**
 * The `page` prop of every layout.
 *
 * @example
 * ```pug
 * @import
 *   import type { PageInfo } from "whippet-lang"
 * @props
 *   page: PageInfo
 *
 * html
 *   head
 *     title {page.title ?? "My site"}
 * ```
 */
export interface PageInfo {
  /**
   * The page's title: a `.whip` page's `@route` load named `title`, else a `.md` page's frontmatter `title`,
   * else its first `#` heading; `null` when there is none.
   */
  readonly title: string | null;
  /** The URL path of the request, for example `/docs/intro`. */
  readonly path: string;
  /**
   * The page's description for search engines and link previews (decision 0214): a `.whip` page's `@route` load
   * named `description`, else a `.md` page's frontmatter `description`; `null` when there is none.
   */
  readonly description: string | null;
  /** A preview image for link previews: a `@route` load or frontmatter key named `image`; `null` without one. */
  readonly image: string | null;
  /** The canonical absolute URL, `site.url` followed by the path; `null` when the config has no `site.url`. */
  readonly url: string | null;
  /**
   * The page's locale when the config has `i18n` (decision 0294), for `html(lang=page.locale ?? "en")`; `null`
   * without `i18n`.
   */
  readonly locale: string | null;
  /**
   * The page in every locale, then `x-default`, for a locale switcher and the `hreflang` links `@whippetHead`
   * writes; `[]` without `i18n`.
   */
  readonly alternates: readonly PageAlternate[];
  /** A Markdown page's frontmatter without `imports`; `{}` for a `.whip` page. */
  readonly frontmatter: Readonly<Record<string, unknown>>;
  /** A Markdown page's headings in document order, with their ids; `[]` for a `.whip` page. */
  readonly headings: readonly PageHeading[];
}

/**
 * The locale of a page and its versions in the other locales, when the config has `i18n`.
 *
 * @example
 * ```ts
 * const locale: PageLocale = { locale: "de", alternates: alternatesOf("/about", config, site) };
 * ```
 */
export interface PageLocale {
  readonly locale: string;
  readonly alternates: readonly PageAlternate[];
}

/** The parts of a page module that describe it: the exports of a compiled `.md` file. */
export interface PageExports {
  readonly frontmatter: Readonly<Record<string, unknown>>;
  readonly headings: readonly PageHeading[];
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHeading(value: unknown): value is PageHeading {
  return isRecord(value) && typeof value.text === "string" && typeof value.id === "string";
}

/**
 * Reads `frontmatter` and `headings` from a page module; a `.whip` page has neither.
 *
 * @example
 * ```ts
 * pageExports(await import("./pages/about.md")); // { frontmatter: { title: "About" }, headings: [...] }
 * ```
 */
export function pageExports(module: unknown): PageExports {
  const frontmatter: unknown = isRecord(module) ? module.frontmatter : undefined;
  const headings: unknown = isRecord(module) ? module.headings : undefined;
  return {
    frontmatter: isRecord(frontmatter) ? frontmatter : {},
    headings: Array.isArray(headings) ? headings.filter(isHeading) : [],
  };
}

/**
 * The {@link PageInfo} of a rendered page from its exports and its `@route` data.
 *
 * @example
 * ```ts
 * pageInfo({ frontmatter: { title: "About" }, headings: [] }, undefined, "/about").title; // "About"
 * pageInfo(exports, undefined, "/about", "https://example.com").url; // "https://example.com/about"
 * pageInfo(exports, undefined, "/de/about", null, { locale: "de", alternates }).locale; // "de"
 * ```
 */
export function pageInfo(
  exports: PageExports,
  route: Readonly<Record<string, unknown>> | undefined,
  path: string,
  site: string | null = null,
  locale: PageLocale | null = null,
): PageInfo {
  const fromRoute = route?.title;
  const fromFrontmatter = exports.frontmatter.title;
  const firstHeading = exports.headings.find((heading) => heading.depth === 1)?.text;
  const title =
    typeof fromRoute === "string"
      ? fromRoute
      : typeof fromFrontmatter === "string"
        ? fromFrontmatter
        : (firstHeading ?? null);
  return {
    title,
    path,
    description: textOf("description", route, exports),
    image: textOf("image", route, exports),
    url: site === null ? null : siteUrl(site, path),
    locale: locale?.locale ?? null,
    alternates: locale?.alternates ?? [],
    frontmatter: exports.frontmatter,
    headings: exports.headings,
  };
}

/** A `@route` load named `key` when it is a string, else the frontmatter's `key` when it is a string. */
function textOf(
  key: string,
  route: Readonly<Record<string, unknown>> | undefined,
  exports: PageExports,
): string | null {
  const fromRoute = route?.[key];
  if (typeof fromRoute === "string") return fromRoute;
  const fromFrontmatter = exports.frontmatter[key];
  return typeof fromFrontmatter === "string" ? fromFrontmatter : null;
}
