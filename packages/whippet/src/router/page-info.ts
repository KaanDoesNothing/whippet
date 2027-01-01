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
 * What an article page says about itself for link previews (decision 0924), from its `og` load:
 * `{ type: "article", publishedTime, modifiedTime, author, tags }`.
 *
 * @example
 * ```ts
 * const article: PageArticle = { publishedTime: "2027-01-01T00:00:00.000Z", modifiedTime: null, authors: ["Ada"], tags: [] };
 * ```
 */
export interface PageArticle {
  /** An ISO 8601 date and time, from a `Date` or a date string. */
  readonly publishedTime: string | null;
  readonly modifiedTime: string | null;
  /** Names or profile URLs, from `author` (a string or a list). */
  readonly authors: readonly string[];
  readonly tags: readonly string[];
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
   * The page in every locale it exists in, then `x-default` when the default locale is one of them, for a locale
   * switcher and the `hreflang` links `@whippetHead` writes; `[]` without `i18n`.
   */
  readonly alternates: readonly PageAlternate[];
  /**
   * The locales the page exists in, in config order (decision 0922): every locale, unless a `@route` load named
   * `locales` lists some, or the page is Markdown with language variants (`about.md`, `about.fr.md`). The page is a
   * 404 in the others. `[]` without `i18n`.
   */
  readonly locales: readonly string[];
  /**
   * The Open Graph type (decision 0924): the `type` of the page's `og` load (or frontmatter `og`), such as
   * `"article"`; `"website"` otherwise.
   */
  readonly type: string;
  /**
   * For `type: "article"`, the article's dates, authors and tags from the same `og` value, written as
   * `article:published_time`, `article:modified_time`, `article:author` and `article:tag`; `null` otherwise.
   */
  readonly article: PageArticle | null;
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
  /** Every locale's version, then `x-default`; {@link pageInfo} keeps those the page exists in. */
  readonly alternates: readonly PageAlternate[];
  /** The locales of a Markdown page's variants (decision 0922); absent when every locale serves the page. */
  readonly available?: readonly string[];
}

/**
 * The header a prerender request's 404 carries when the page does not exist in the requested language (decision
 * 0922), so the build skips that language instead of failing.
 *
 * @example
 * ```ts
 * response.headers.get(MISSING_LOCALE_HEADER); // "1"
 * ```
 */
export const MISSING_LOCALE_HEADER = "x-whippet-missing-locale";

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
    ...localesOf(locale, route),
    ...graphOf(route?.og ?? exports.frontmatter.og),
    frontmatter: exports.frontmatter,
    headings: exports.headings,
  };
}

/** An Open Graph type: `website`, `article`, `profile`, `video.movie` and the like. */
const GRAPH_TYPE = /^[a-z]+(?:\.[a-z_]+)?$/;

/** An ISO 8601 date and time from a `Date` or a string that parses as one; `null` otherwise. */
function isoTime(value: unknown): string | null {
  const time = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
  return time === null || Number.isNaN(time.getTime()) ? null : time.toISOString();
}

const strings = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === "string" && item !== "");

/**
 * The Open Graph type and article details of a page's `og` value (decision 0924). Only `type: "article"` has
 * details; anything that is not a known shape is ignored, as other loads with a meaning are.
 */
function graphOf(og: unknown): Pick<PageInfo, "type" | "article"> {
  if (typeof og !== "object" || og === null || Array.isArray(og)) return { type: "website", article: null };
  const type: unknown = Reflect.get(og, "type");
  const graphType = typeof type === "string" && GRAPH_TYPE.test(type) ? type : "website";
  if (graphType !== "article") return { type: graphType, article: null };
  return {
    type: graphType,
    article: {
      publishedTime: isoTime(Reflect.get(og, "publishedTime")),
      modifiedTime: isoTime(Reflect.get(og, "modifiedTime")),
      authors: strings(Reflect.get(og, "author")),
      tags: strings(Reflect.get(og, "tags")),
    },
  };
}

/**
 * The locales a page exists in and its alternates in them (decision 0922): a `locales` load that is a list of
 * strings wins, then a Markdown page's variants, else every locale. Codes that are not locales of the site are
 * ignored; `x-default` stays only when the default locale's version does.
 */
function localesOf(
  locale: PageLocale | null,
  route: Readonly<Record<string, unknown>> | undefined,
): Pick<PageInfo, "locales" | "alternates"> {
  if (locale === null) return { locales: [], alternates: [] };
  const all = locale.alternates.filter((alternate) => alternate.locale !== "x-default");
  const loaded: unknown = route?.locales;
  const listed =
    Array.isArray(loaded) && loaded.every((code) => typeof code === "string")
      ? // `every` checked each element, which TypeScript does not narrow an array by.
        (loaded as readonly string[])
      : (locale.available ?? null);
  const kept = listed === null ? all : all.filter((alternate) => listed.includes(alternate.locale));
  const paths = new Set(kept.map((alternate) => alternate.path));
  const fallback = locale.alternates.filter(
    (alternate) => alternate.locale === "x-default" && paths.has(alternate.path),
  );
  return { locales: kept.map((alternate) => alternate.locale), alternates: [...kept, ...fallback] };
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
