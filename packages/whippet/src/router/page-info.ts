/**
 * What a page tells its layouts (decision 0161): a title, the URL path and, for Markdown pages, the frontmatter
 * and headings. Layouts receive it as their one prop, `page`, so a layout can fill `<title>`, mark the current
 * link or print a table of contents without a page-to-layout channel of its own.
 */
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
  /** A Markdown page's frontmatter without `imports`; `{}` for a `.whip` page. */
  readonly frontmatter: Readonly<Record<string, unknown>>;
  /** A Markdown page's headings in document order, with their ids; `[]` for a `.whip` page. */
  readonly headings: readonly PageHeading[];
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
 * ```
 */
export function pageInfo(
  exports: PageExports,
  route: Readonly<Record<string, unknown>> | undefined,
  path: string,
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
  return { title, path, frontmatter: exports.frontmatter, headings: exports.headings };
}
