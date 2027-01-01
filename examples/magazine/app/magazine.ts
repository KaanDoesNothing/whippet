/**
 * The magazine's queries over the two collections: articles and authors of one language, pages of the article
 * list, tags and related articles. Pages and the feed and search routes all read through here.
 */
import type { Static } from "elysia";
import { content, type ContentEntry } from "whippet-lang/content";
import type { article, author, Tag } from "./content";

/** Articles per page of the home page and of each tag. */
export const PAGE_SIZE = 4;

/** The languages of the magazine; the first is the default, served without a prefix. */
export const LOCALES = ["en", "fr"] as const;
export type Locale = (typeof LOCALES)[number];

/** One article in one language. `slug` is the file name, the same in every language. */
export interface Article {
  readonly slug: string;
  readonly locale: Locale;
  readonly entry: ContentEntry<Static<typeof article>>;
}

/** One author in one language. */
export interface Author {
  readonly slug: string;
  readonly entry: ContentEntry<Static<typeof author>>;
}

/** `en/kiln` → `["en", "kiln"]`; `null` for a file outside a language folder. */
function split(slug: string): readonly [Locale, string] | null {
  const [locale, name, ...rest] = slug.split("/");
  if (name === undefined || rest.length > 0) return null;
  const known = LOCALES.find((code) => code === locale);
  return known === undefined ? null : [known, name];
}

/**
 * The published articles of `locale`, newest first.
 *
 * @example
 * ```ts
 * (await articles("fr"))[0]?.entry.data.title;
 * ```
 */
export async function articles(locale: string): Promise<Article[]> {
  const found: Article[] = [];
  for (const entry of await content("articles")) {
    const parts = split(entry.slug);
    if (parts?.[0] !== locale || entry.data.draft === true) continue;
    found.push({ slug: parts[1], locale: parts[0], entry });
  }
  return found;
}

/** The article `slug` of `locale`, or `undefined`. */
export async function findArticle(locale: string, slug: string): Promise<Article | undefined> {
  return (await articles(locale)).find((found) => found.slug === slug);
}

/** The authors of `locale`, by name. */
export async function authors(locale: string): Promise<Author[]> {
  const found: Author[] = [];
  for (const entry of await content("authors")) {
    const parts = split(entry.slug);
    if (parts?.[0] === locale) found.push({ slug: parts[1], entry });
  }
  return found;
}

/** The author `slug` of `locale`, or `undefined`. */
export async function findAuthor(locale: string, slug: string): Promise<Author | undefined> {
  return (await authors(locale)).find((found) => found.slug === slug);
}

/** A page of a list: its items, its number and how many pages there are. */
export interface Page<T> {
  readonly items: readonly T[];
  readonly number: number;
  readonly count: number;
}

/**
 * Page `number` (from 1) of `items`; `null` when there is no such page, so a page can answer 404.
 *
 * @example
 * ```ts
 * paginate([1, 2, 3, 4, 5], 2, 4); // { items: [5], number: 2, count: 2 }
 * ```
 */
export function paginate<T>(items: readonly T[], number: number, size = PAGE_SIZE): Page<T> | null {
  const count = Math.max(1, Math.ceil(items.length / size));
  if (!Number.isInteger(number) || number < 1 || number > count) return null;
  return { items: items.slice((number - 1) * size, number * size), number, count };
}

/** Every tag of `list`, with how many articles have it, most used first, then by name. */
export function tagCounts(list: readonly Article[]): { tag: Tag; count: number }[] {
  const counts = new Map<Tag, number>();
  for (const found of list) for (const tag of found.entry.data.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/**
 * Up to `limit` other articles, by how many tags they share with `current`, then by the same author, then newest.
 *
 * @example
 * ```ts
 * related(kiln, await articles("en")).map((found) => found.slug); // ["terraces", "loom", ...]
 * ```
 */
export function related(current: Article, list: readonly Article[], limit = 3): Article[] {
  const tags = new Set(current.entry.data.tags);
  const score = (other: Article): number =>
    other.entry.data.tags.filter((tag) => tags.has(tag)).length * 2 +
    (other.entry.data.author === current.entry.data.author ? 1 : 0);
  return list
    .filter((other) => other.slug !== current.slug && score(other) > 0)
    .map((other, index) => ({ other, index, score: score(other) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map(({ other }) => other);
}

/** `path` in `locale`: unprefixed for the default language. For code without a request, such as feeds. */
export function pathIn(locale: string, path: string): string {
  if (locale === LOCALES[0]) return path;
  return path === "/" ? `/${locale}` : `/${locale}${path}`;
}
