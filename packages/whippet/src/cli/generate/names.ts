/**
 * Names for `whippet make` (decision 0581): one input such as `blog-post`, `BlogPost` or `blog post`, checked and
 * turned into every spelling a template needs.
 */

/**
 * The spellings of one name.
 *
 * @example
 * ```ts
 * const names: NameForms = spell("blog-post");
 * names.pascal; // "BlogPost"
 * names.table; // "blog_posts"
 * ```
 */
export interface NameForms {
  /** `blog-post`: file names, job and event names. */
  readonly kebab: string;
  /** `BlogPost`: components and types. */
  readonly pascal: string;
  /** `blogPost`: variables. */
  readonly camel: string;
  /** `Blog post`: titles and descriptions. */
  readonly title: string;
  /** `blogPosts`: the variable holding a model. */
  readonly plural: string;
  /** `blog_posts`: a table name. */
  readonly table: string;
}

/** Splits `BlogPost`, `blog-post`, `blog_post` and `blog post` into lower-case words. */
function words(input: string): string[] {
  return input
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[\s_-]+/)
    .filter((word) => word !== "")
    .map((word) => word.toLowerCase());
}

/** English plural of one word, good enough for table names: `post` → `posts`, `category` → `categories`. */
function pluralWord(word: string): string {
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  if (/(?:s|x|z|ch|sh)$/.test(word)) return `${word}es`;
  return `${word}s`;
}

const upper = (word: string): string => (word[0] ?? "").toUpperCase() + word.slice(1);

/**
 * Checks a simple name: letters first, then letters, digits, spaces, `-` or `_`; at most 64 characters. Returns
 * a message for anything else.
 *
 * @example
 * ```ts
 * checkName("welcome-email"); // null
 * checkName("../x"); // "the name must start with a letter ..."
 * ```
 */
export function checkName(input: string): string | null {
  if (/^[A-Za-z][A-Za-z0-9 _-]{0,63}$/.test(input) && words(input).length > 0) return null;
  return `the name must start with a letter and use only letters, digits, -, _ or spaces (at most 64): ${JSON.stringify(input)}.`;
}

/**
 * Every spelling of a checked name.
 *
 * @example
 * ```ts
 * spell("Category").table; // "categories"
 * spell("UserCard").kebab; // "user-card"
 * ```
 */
export function spell(input: string): NameForms {
  const parts = words(input);
  const last = parts.at(-1) ?? "";
  const pluralParts = [...parts.slice(0, -1), pluralWord(last)];
  const camel = (list: readonly string[]) => (list[0] ?? "") + list.slice(1).map(upper).join("");
  return {
    kebab: parts.join("-"),
    pascal: parts.map(upper).join(""),
    camel: camel(parts),
    title: upper(parts.join(" ")),
    plural: camel(pluralParts),
    table: pluralParts.join("_"),
  };
}

/**
 * One segment of a route path: a name, `[param]` or `[...rest]`.
 *
 * @example
 * ```ts
 * const segment: RouteSegment = { kind: "param", name: "slug" };
 * ```
 */
export type RouteSegment =
  { readonly kind: "static"; readonly text: string } | { readonly kind: "param" | "rest"; readonly name: string };

/**
 * Checks the path of a page or server route, such as `blog/[slug]` or `docs/[...path]`. Static segments are
 * lower-case words with `-`; parameters are identifiers. Returns the segments or a message.
 *
 * @example
 * ```ts
 * routeSegments("blog/[slug]"); // [{ kind: "static", text: "blog" }, { kind: "param", name: "slug" }]
 * routeSegments("Blog Posts"); // "each part of the path must be ..."
 * ```
 */
export function routeSegments(input: string): RouteSegment[] | string {
  const path = input.replace(/^\/+/, "").replace(/\/+$/, "");
  if (path === "") return [{ kind: "static", text: "index" }];
  const segments: RouteSegment[] = [];
  for (const part of path.split("/")) {
    const param = /^\[(\.\.\.)?([A-Za-z_][A-Za-z0-9_]*)\]$/.exec(part);
    if (param !== null) segments.push({ kind: param[1] === undefined ? "param" : "rest", name: param[2] ?? "" });
    else if (/^[a-z0-9][a-z0-9.-]*$/.test(part) && !part.includes("..")) segments.push({ kind: "static", text: part });
    else {
      return (
        `each part of the path must be lower-case letters, digits, . and -, or [param] or [...rest]: ` +
        `${JSON.stringify(part)} in ${JSON.stringify(input)}.`
      );
    }
  }
  const rest = segments.findIndex((segment) => segment.kind === "rest");
  if (rest >= 0 && rest !== segments.length - 1) return `a [...rest] part must come last: ${JSON.stringify(input)}.`;
  return segments;
}

/**
 * The file path (without extension) and URL of route segments.
 *
 * @example
 * ```ts
 * routeOf(routeSegments("blog/[slug]") as RouteSegment[]); // { file: "blog/[slug]", url: "/blog/:slug" }
 * ```
 */
export function routeOf(segments: readonly RouteSegment[]): { readonly file: string; readonly url: string } {
  const file = segments.map((segment) =>
    segment.kind === "static" ? segment.text : segment.kind === "param" ? `[${segment.name}]` : `[...${segment.name}]`,
  );
  const url = segments
    .filter(
      (segment, index) => !(segment.kind === "static" && segment.text === "index" && index === segments.length - 1),
    )
    .map((segment) => (segment.kind === "static" ? segment.text : segment.kind === "param" ? `:${segment.name}` : "*"));
  return { file: file.join("/"), url: `/${url.join("/")}` };
}
