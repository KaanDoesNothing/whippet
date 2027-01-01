/**
 * RSS 2.0 and Atom feeds from a collection or any list (decision 0921). Pure apart from {@link siteUrl}, which turns
 * paths into the absolute links feed readers need, from `site.url`.
 */
import { siteUrl } from "../router/site-url";
import type { MarkdownComponent } from "./entry";

/**
 * One entry of a feed.
 *
 * @example
 * ```ts
 * const item: FeedItem = { title: "Hello", link: "/blog/hello", date: new Date("2027-01-01"), summary: "First post." };
 * ```
 */
export interface FeedItem {
  readonly title: string;
  /** The item's page: a path of the site (`/blog/hello`), made absolute with `site.url`, or an absolute URL. */
  readonly link: string;
  /** When it was published. */
  readonly date: Date;
  /** When it last changed, for Atom's `updated`. Defaults to `date`. */
  readonly updated?: Date;
  /** Plain text: RSS `description`, Atom `summary`. */
  readonly summary?: string;
  /** The whole item as HTML, for readers that show it: RSS `content:encoded`, Atom `content`. See {@link renderEntry}. */
  readonly content?: string;
  /** The author's name. */
  readonly author?: string;
  /** Tags: RSS `category`, Atom `category term`. */
  readonly categories?: readonly string[];
  /** A stable identifier. Defaults to the absolute link, which must then never change. */
  readonly id?: string;
}

/**
 * Options of {@link feed}.
 *
 * @example
 * ```ts
 * const options: FeedOptions = { format: "atom", title: "Notes", path: "/atom.xml" };
 * ```
 */
export interface FeedOptions {
  /** `rss` for RSS 2.0, `atom` for Atom (RFC 4287). */
  readonly format: "rss" | "atom";
  readonly title: string;
  /** RSS requires a description; it defaults to the title. Atom writes it as `subtitle`. */
  readonly description?: string;
  /** Where the feed itself is served, such as `/feed.xml` or `/fr/atom.xml`: its `self` link. */
  readonly path: string;
  /** The page the feed belongs to. Defaults to `/`. */
  readonly link?: string;
  /** The feed's language, such as `fr`. */
  readonly language?: string;
  /** The feed's author. Atom needs one for every entry, so an entry without an author gets this, else the title. */
  readonly author?: string;
  /** The newest items to keep, in the order given. Defaults to all of them. */
  readonly limit?: number;
}

/**
 * The content type to answer a feed with.
 *
 * @example
 * ```ts
 * new Response(xml, { headers: { "content-type": FEED_TYPES.rss } });
 * ```
 */
export const FEED_TYPES = {
  rss: "application/rss+xml; charset=utf-8",
  atom: "application/atom+xml; charset=utf-8",
} as const;

// XML 1.0 forbids most control characters even when escaped; a feed with one is rejected whole by strict readers.
const INVALID = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu;

/** Text escaped for XML element content and attribute values. */
function xml(text: string): string {
  return text
    .replace(INVALID, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/** HTML in a CDATA section; a `]]>` inside is split across two sections, the only sequence CDATA cannot hold. */
function cdata(html: string): string {
  return `<![CDATA[${html.replace(INVALID, "").replaceAll("]]>", "]]]]><![CDATA[>")}]]>`;
}

/** An absolute URL for a path of the site; absolute URLs pass through. */
function absolute(link: string): string {
  return /^[a-z][a-z\d+.-]*:/i.test(link) ? link : siteUrl(link);
}

function checkDate(date: Date, what: string): Date {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new TypeError(`feed: ${what} is not a valid Date. Give each item a date, such as entry.data.date.`);
  }
  return date;
}

const newest = (items: readonly FeedItem[]): Date =>
  items.reduce((latest, item) => {
    const date = item.updated ?? item.date;
    return date > latest ? date : latest;
  }, new Date(0));

function rss(items: readonly FeedItem[], options: FeedOptions): string {
  const lines = items.map((item) => {
    const link = absolute(item.link);
    const id = item.id ?? link;
    return [
      "    <item>",
      `      <title>${xml(item.title)}</title>`,
      `      <link>${xml(link)}</link>`,
      `      <guid isPermaLink="${String(item.id === undefined)}">${xml(id)}</guid>`,
      `      <pubDate>${item.date.toUTCString()}</pubDate>`,
      ...(item.author === undefined ? [] : [`      <dc:creator>${xml(item.author)}</dc:creator>`]),
      ...(item.summary === undefined ? [] : [`      <description>${xml(item.summary)}</description>`]),
      ...(item.content === undefined ? [] : [`      <content:encoded>${cdata(item.content)}</content:encoded>`]),
      ...(item.categories ?? []).map((category) => `      <category>${xml(category)}</category>`),
      "    </item>",
    ].join("\n");
  });
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    "  <channel>",
    `    <title>${xml(options.title)}</title>`,
    `    <link>${xml(absolute(options.link ?? "/"))}</link>`,
    `    <description>${xml(options.description ?? options.title)}</description>`,
    ...(options.language === undefined ? [] : [`    <language>${xml(options.language)}</language>`]),
    `    <atom:link href="${xml(absolute(options.path))}" rel="self" type="application/rss+xml"/>`,
    ...(items.length === 0 ? [] : [`    <lastBuildDate>${newest(items).toUTCString()}</lastBuildDate>`]),
    ...lines,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

function atom(items: readonly FeedItem[], options: FeedOptions): string {
  const fallbackAuthor = options.author ?? options.title;
  const lines = items.map((item) => {
    const link = absolute(item.link);
    return [
      "  <entry>",
      `    <title>${xml(item.title)}</title>`,
      `    <link rel="alternate" href="${xml(link)}"/>`,
      `    <id>${xml(item.id ?? link)}</id>`,
      `    <published>${item.date.toISOString()}</published>`,
      `    <updated>${(item.updated ?? item.date).toISOString()}</updated>`,
      `    <author><name>${xml(item.author ?? fallbackAuthor)}</name></author>`,
      ...(item.summary === undefined ? [] : [`    <summary>${xml(item.summary)}</summary>`]),
      // `xml:base` resolves the relative links and images of the HTML against the item's page.
      ...(item.content === undefined
        ? []
        : [`    <content type="html" xml:base="${xml(link)}">${xml(item.content)}</content>`]),
      ...(item.categories ?? []).map((category) => `    <category term="${xml(category)}"/>`),
      "  </entry>",
    ].join("\n");
  });
  const home = absolute(options.link ?? "/");
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<feed xmlns="http://www.w3.org/2005/Atom"${options.language === undefined ? "" : ` xml:lang="${xml(options.language)}"`}>`,
    `  <title>${xml(options.title)}</title>`,
    ...(options.description === undefined ? [] : [`  <subtitle>${xml(options.description)}</subtitle>`]),
    `  <id>${xml(home)}</id>`,
    `  <link rel="alternate" href="${xml(home)}"/>`,
    `  <link rel="self" type="application/atom+xml" href="${xml(absolute(options.path))}"/>`,
    `  <updated>${newest(items).toISOString()}</updated>`,
    ...(options.author === undefined ? [] : [`  <author><name>${xml(options.author)}</name></author>`]),
    ...lines,
    "</feed>",
    "",
  ].join("\n");
}

/**
 * A feed as XML: RSS 2.0 or Atom, escaped, with absolute links from `site.url` and dates in each format's syntax
 * (RFC 822 for RSS, RFC 3339 for Atom). Give `FeedItem`s, or any list with `item` to map each element; `item` may
 * be async. Answer it from a server route with {@link FEED_TYPES}, and list the route's path in `prerender.routes`
 * so a prerendered or static build writes it as a file.
 *
 * @example
 * ```ts
 * import { content, feed } from "whippet-lang/content";
 *
 * const xml = await feed(await content("blog"), {
 *   format: "rss",
 *   title: "Notes",
 *   path: "/feed.xml",
 *   item: (post) => ({ title: post.data.title, link: `/blog/${post.slug}`, date: post.data.date }),
 * });
 * ```
 */
export function feed(items: readonly FeedItem[], options: FeedOptions): Promise<string>;
export function feed<Item>(
  items: readonly Item[],
  options: FeedOptions & { readonly item: (item: Item) => FeedItem | Promise<FeedItem> },
): Promise<string>;
export async function feed(
  items: readonly unknown[],
  options: FeedOptions & { readonly item?: (item: unknown) => FeedItem | Promise<FeedItem> },
): Promise<string> {
  const kept = options.limit === undefined ? items : items.slice(0, options.limit);
  // Without `item` the overloads only accept FeedItems.
  const map = options.item ?? ((item: unknown) => item as FeedItem);
  const mapped = await Promise.all(kept.map((item) => Promise.resolve(map(item))));
  mapped.forEach((item, index) => {
    checkDate(item.date, `item ${String(index + 1)} (${item.title}): date`);
    if (item.updated !== undefined) checkDate(item.updated, `item ${String(index + 1)} (${item.title}): updated`);
  });
  // The type allows only the two, but a config written in JavaScript or read from JSON may say anything.
  const format: string = options.format;
  if (format === "rss") return rss(mapped, options);
  if (format === "atom") return atom(mapped, options);
  throw new TypeError(`feed: format must be "rss" or "atom", not ${JSON.stringify(format)}.`);
}

/**
 * The HTML of a collection entry, rendered outside a page: for a feed's `content`, an email or a search index.
 * Components in the Markdown render as on a page, without a request (`currentUser` is nobody). Links stay as the
 * Markdown wrote them; Atom resolves relative ones against the item's link.
 *
 * @example
 * ```ts
 * import { renderEntry } from "whippet-lang/content";
 *
 * const html = await renderEntry(post); // "<h2 id=\"intro\">Intro</h2>\n<p>..."
 * ```
 */
export async function renderEntry(entry: { readonly load: () => Promise<MarkdownComponent> }): Promise<string> {
  const component = await entry.load();
  return component.render({});
}
