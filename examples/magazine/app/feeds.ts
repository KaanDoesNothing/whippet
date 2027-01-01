/**
 * The magazine's feeds, RSS 2.0 and Atom, and the search index, built from the articles collection. `feed()`
 * (decision 0921) escapes the text, writes each format's dates and makes the links absolute from `site.url`.
 */
import { feed, type FeedItem } from "whippet-lang/content";
import en from "./locales/en.json";
import fr from "./locales/fr.json";
import { articles, findAuthor, pathIn, type Article } from "./magazine";

/** The newest articles a feed lists. */
const FEED_SIZE = 20;

/** The magazine's name per language, for feeds (which have no request to translate with). */
const TITLES: Readonly<Record<string, string>> = { en: en.site.name, fr: fr.site.name };

/** One story as a feed item, with its author's name in the feed's language. */
async function feedItem(locale: string, article: Article): Promise<FeedItem> {
  const { title, date, description, tags, author } = article.entry.data;
  const name = (await findAuthor(locale, author))?.entry.data.name;
  return {
    title,
    link: pathIn(locale, `/articles/${article.slug}`),
    date,
    summary: description,
    categories: tags,
    ...(name === undefined ? {} : { author: name }),
  };
}

/**
 * The feed of `locale`, RSS at `/feed.xml` or Atom at `/atom.xml`.
 *
 * @example
 * ```ts
 * const body = await storyFeed("fr", "rss"); // <rss version="2.0" ...
 * ```
 */
export async function storyFeed(locale: string, format: "rss" | "atom"): Promise<string> {
  return feed(await articles(locale), {
    format,
    title: TITLES[locale] ?? "",
    path: pathIn(locale, format === "rss" ? "/feed.xml" : "/atom.xml"),
    link: pathIn(locale, "/"),
    language: locale,
    limit: FEED_SIZE,
    item: (article) => feedItem(locale, article),
  });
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
