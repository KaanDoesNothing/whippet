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
  // Open Graph writes locales with an underscore: `pt_BR`.
  if (page.locale !== null) graph.push(property("og:locale", page.locale.replaceAll("-", "_")));
  if (graph.length === 0) return tags.join("");
  graph.push(property("og:type", "website"), meta("twitter:card", image === null ? "summary" : "summary_large_image"));
  return [...tags, ...graph].join("");
}
