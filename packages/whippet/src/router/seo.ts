/**
 * The head tags of a file route (decision 0214): what `@whippetHead` writes before the page's styles, built from the
 * page's {@link PageInfo}, with `hreflang` alternates and `og:locale` for localized pages (decision 0294). `<title>` is not among them: the layout writes it from `page.title`, as before.
 */
import { escape } from "../server/escape";
import type { PageInfo } from "./page-info";

/** An `http(s)` URL for `og:image`, resolved against the page's canonical URL when it has one. */
function imageUrl(image: string, base: string | null): string | null {
  try {
    const url = base === null ? new URL(image) : new URL(image, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    // A relative image without `site.url` cannot be made absolute, and link previews need absolute URLs.
    return null;
  }
}

const meta = (name: string, content: string): string => `<meta name="${name}" content="${escape(content)}">`;
const property = (name: string, content: string): string => `<meta property="${name}" content="${escape(content)}">`;

/**
 * The description, canonical link and Open Graph tags of a page, or `""` when the page has no description, no
 * image and no canonical URL.
 *
 * @example
 * ```ts
 * headTags({ title: "About", description: "Who we are", image: null, url: "https://example.com/about", ... });
 * // '<meta name="description" content="Who we are"><link rel="canonical" href="https://example.com/about">...'
 * ```
 */
export function headTags(page: PageInfo): string {
  // A title alone writes nothing, so a site that sets none of the new values keeps exactly its old head.
  if (page.description === null && page.image === null && page.url === null) return "";
  const tags: string[] = [];
  if (page.description !== null) tags.push(meta("description", page.description));
  if (page.url !== null) tags.push(`<link rel="canonical" href="${escape(page.url)}">`);
  // Search engines need absolute URLs in hreflang links, so they come only with `site.url`.
  for (const alternate of page.alternates) {
    if (alternate.url === null) continue;
    tags.push(`<link rel="alternate" hreflang="${escape(alternate.locale)}" href="${escape(alternate.url)}">`);
  }
  const image = page.image === null ? null : imageUrl(page.image, page.url);
  const graph: string[] = [];
  if (page.title !== null) graph.push(property("og:title", page.title));
  if (page.description !== null) graph.push(property("og:description", page.description));
  if (page.url !== null) graph.push(property("og:url", page.url));
  if (image !== null) graph.push(property("og:image", image));
  if (page.locale !== null) graph.push(property("og:locale", graphLocale(page.locale)));
  if (graph.length === 0) return tags.join("");
  graph.push(property("og:type", page.type));
  // The article's own properties follow `og:type` (decision 0924).
  const article = page.article;
  if (article !== null) {
    if (article.publishedTime !== null) graph.push(property("article:published_time", article.publishedTime));
    if (article.modifiedTime !== null) graph.push(property("article:modified_time", article.modifiedTime));
    for (const author of article.authors) graph.push(property("article:author", author));
    for (const tag of article.tags) graph.push(property("article:tag", tag));
  }
  graph.push(meta("twitter:card", image === null ? "summary" : "summary_large_image"));
  return [...tags, ...graph].join("");
}

/**
 * A locale as Open Graph writes it, language and region with an underscore (decision 0924): `pt-BR` is `pt_BR`,
 * and a tag without a region gets its likely one, so `fr` is `fr_FR` and `en` is `en_US`.
 *
 * @example
 * ```ts
 * graphLocale("fr"); // "fr_FR"
 * ```
 */
export function graphLocale(tag: string): string {
  try {
    const locale = new Intl.Locale(tag);
    const region = locale.region ?? locale.maximize().region;
    return region === undefined ? locale.language : `${locale.language}_${region}`;
  } catch {
    // Not a valid tag; the i18n option checks its locales, so this is only a safety net.
    return tag.replaceAll("-", "_");
  }
}
