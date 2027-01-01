/**
 * Content entries: one compiled Markdown file with the facts a listing page needs (decision 0144).
 * Pure: the loader in `load.ts` reads the files and passes their compiled results here.
 */
import type { MarkdownHeading } from "../compiler/markdown";
import type { Component } from "../server/component";

/**
 * A Markdown page component. Markdown files take no props.
 *
 * @example
 * ```ts
 * const Page: MarkdownComponent = await entry.load();
 * ```
 */
export type MarkdownComponent = Component<Record<string, never>>;

/**
 * One compiled file, before validation.
 *
 * @example
 * ```ts
 * const source: ContentSource = { file: "hello.md", path: "hello.md", frontmatter: { title: "Hello" }, headings: [], words: 1, load };
 * ```
 */
export interface ContentSource {
  /** Path of the file on disk, or any stable name for it; used in error messages. */
  readonly file: string;
  /** Path inside the collection with `/` separators, for example `2026/hello.md`. */
  readonly path: string;
  readonly frontmatter: Readonly<Record<string, unknown>>;
  readonly headings: readonly MarkdownHeading[];
  readonly words: number;
  /** Imports the compiled page component. */
  readonly load: () => Promise<MarkdownComponent>;
}

/**
 * A validated entry of a collection. `Data` is the frontmatter's type, from the collection's schema.
 *
 * @example
 * ```ts
 * const posts: readonly ContentEntry<Post>[] = await content("blog");
 * posts.map((post) => `${post.slug}: ${post.data.title} (${String(post.readingTime)} min)`);
 * ```
 */
export interface ContentEntry<Data> {
  /** URL-ready name from the path: `2026/hello.md` becomes `2026/hello`, `guide/index.md` becomes `guide`. */
  readonly slug: string;
  readonly path: string;
  readonly file: string;
  /** The frontmatter, validated and decoded by the schema when there is one. */
  readonly data: Data;
  readonly headings: readonly MarkdownHeading[];
  readonly words: number;
  /** Whole minutes to read, at least 1. */
  readonly readingTime: number;
  /** Imports the page component, to render the entry. */
  readonly load: () => Promise<MarkdownComponent>;
  /** The entry's language, in a collection with `i18n: true` (decision 0922). */
  readonly locale?: string;
  /**
   * The languages that have an entry with this slug, in config order, in a collection with `i18n: true`: the
   * value of a page's `locales` load, so the page exists, and is linked, only in those languages.
   */
  readonly locales?: readonly string[];
}

/**
 * Words per minute used for reading time unless a collection sets its own.
 *
 * @example
 * ```ts
 * const minutes = Math.ceil(entry.words / WORDS_PER_MINUTE); // 200 words a minute
 * ```
 */
export const WORDS_PER_MINUTE = 200;

/**
 * The slug for a path inside a collection: the extension is removed, and so is a final `index`. A string
 * `slug` in the frontmatter replaces it.
 *
 * @example
 * ```ts
 * slugFromPath("2026/hello.md"); // "2026/hello"
 * slugFromPath("guide/index.md"); // "guide"
 * slugFromPath("index.md"); // ""
 * ```
 */
export function slugFromPath(path: string): string {
  const withoutExtension = path.replaceAll("\\", "/").replace(/\.[^./]+$/, "");
  return withoutExtension === "index" ? "" : withoutExtension.replace(/\/index$/, "");
}

/**
 * Whole minutes needed to read `words` words, never less than one.
 *
 * @example
 * ```ts
 * readingTime(450); // 3
 * readingTime(0); // 1
 * ```
 */
export function readingTime(words: number, wordsPerMinute = WORDS_PER_MINUTE): number {
  return Math.max(1, Math.ceil(words / wordsPerMinute));
}
