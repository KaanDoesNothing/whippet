/**
 * The magazine's feeds, RSS 2.0 and Atom, and the search index, built from the articles collection. Links are
 * absolute, from `site.url`, because feed readers have no base address.
 */
import { siteUrl } from "whippet-lang/app";
import en from "./locales/en.json";
import fr from "./locales/fr.json";
import { articles, findAuthor, pathIn, type Article } from "./magazine";

/** The newest articles a feed lists. */
const FEED_SIZE = 20;

/** The magazine's name per language, for feeds (which have no request to translate with). */
const TITLES: Readonly<Record<string, string>> = { en: en.site.name, fr: fr.site.name };

/** Escapes text for XML element content and attribute values. */
function xml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

async function authorName(locale: string, article: Article): Promise<string> {
  return (await findAuthor(locale, article.entry.data.author))?.entry.data.name ?? TITLES[locale] ?? "";
}

/**
 * The RSS 2.0 feed of `locale`.
 *
 * @example
 * ```ts
 * const body = await rssFeed("fr"); // <rss version="2.0">...
 * ```
 */
export async function rssFeed(locale: string): Promise<string> {
  const list = (await articles(locale)).slice(0, FEED_SIZE);
  const items: string[] = [];
  for (const article of list) {
    const link = siteUrl(pathIn(locale, `/articles/${article.slug}`));
    items.push(`    <item>
      <title>${xml(article.entry.data.title)}</title>
      <link>${xml(link)}</link>
      <guid isPermaLink="true">${xml(link)}</guid>
      <pubDate>${article.entry.data.date.toUTCString()}</pubDate>
      <dc:creator>${xml(await authorName(locale, article))}</dc:creator>
      <description>${xml(article.entry.data.description)}</description>
${article.entry.data.tags.map((tag) => `      <category>${xml(tag)}</category>`).join("\n")}
    </item>`);
  }
  const home = siteUrl(pathIn(locale, "/"));
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${xml(TITLES[locale] ?? "")}</title>
    <link>${xml(home)}</link>
    <description>${xml(TITLES[locale] ?? "")}</description>
    <language>${locale}</language>
    <atom:link href="${xml(siteUrl(pathIn(locale, "/feed.xml")))}" rel="self" type="application/rss+xml"/>
${list[0] === undefined ? "" : `    <lastBuildDate>${list[0].entry.data.date.toUTCString()}</lastBuildDate>\n`}${items.join("\n")}
  </channel>
</rss>
`;
}

/**
 * The Atom feed of `locale`.
 *
 * @example
 * ```ts
 * const body = await atomFeed("en"); // <feed xmlns="http://www.w3.org/2005/Atom">...
 * ```
 */
export async function atomFeed(locale: string): Promise<string> {
  const list = (await articles(locale)).slice(0, FEED_SIZE);
  const entries: string[] = [];
  for (const article of list) {
    const link = siteUrl(pathIn(locale, `/articles/${article.slug}`));
    const date = article.entry.data.date.toISOString();
    entries.push(`  <entry>
    <title>${xml(article.entry.data.title)}</title>
    <link href="${xml(link)}"/>
    <id>${xml(link)}</id>
    <published>${date}</published>
    <updated>${date}</updated>
    <author><name>${xml(await authorName(locale, article))}</name></author>
    <summary>${xml(article.entry.data.description)}</summary>
${article.entry.data.tags.map((tag) => `    <category term="${xml(tag)}"/>`).join("\n")}
  </entry>`);
  }
  const self = siteUrl(pathIn(locale, "/atom.xml"));
  const updated = list[0]?.entry.data.date.toISOString() ?? new Date(0).toISOString();
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${locale}">
  <title>${xml(TITLES[locale] ?? "")}</title>
  <id>${xml(siteUrl(pathIn(locale, "/")))}</id>
  <link href="${xml(siteUrl(pathIn(locale, "/")))}"/>
  <link rel="self" href="${xml(self)}"/>
  <updated>${updated}</updated>
${entries.join("\n")}
</feed>
`;
}

/** One article in the search index: what the search box matches and shows. */
export interface SearchEntry {
  readonly url: string;
  readonly title: string;
  readonly description: string;
  /**
   * What a search matches: title, description, tag names and headings, in lower case without accents, so
   * "maree" finds "marée".
   */
  readonly text: string;
}

/** Lower case, without accents. */
export function fold(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

/**
 * The search index of `locale`: small enough to load whole (about 300 bytes a story).
 *
 * @example
 * ```ts
 * (await searchIndex("en"))[0]?.url; // "/articles/salt-marsh"
 * ```
 */
export async function searchIndex(locale: string): Promise<SearchEntry[]> {
  // A route outside a page has no language prefix, so `translate()` would answer in the visitor's remembered
  // language rather than the index's: read the catalog of `locale` directly.
  const tagNames = (locale === "fr" ? fr : en).tags;
  return (await articles(locale)).map((article) => ({
    url: pathIn(locale, `/articles/${article.slug}`),
    title: article.entry.data.title,
    description: article.entry.data.description,
    text: fold(
      [
        article.entry.data.title,
        article.entry.data.description,
        ...article.entry.data.tags.map((tag) => tagNames[tag]),
        ...article.entry.headings.map((heading) => heading.text),
      ].join(" "),
    ),
  }));
}
