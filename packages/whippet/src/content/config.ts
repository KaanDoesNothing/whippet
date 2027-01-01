/**
 * The `content` option of `whippet.config.ts` (decision 0163): where collections live and how each one is
 * validated. Types only; `registry.ts` applies them.
 */
import type { TSchema } from "elysia";

/**
 * One collection in the config: a folder of Markdown files under the content directory.
 *
 * @example
 * ```ts
 * const blog: CollectionConfig = { schema: t.Object({ title: t.String(), date: t.Date() }), sort: "date" };
 * ```
 */
export interface CollectionConfig {
  /** Frontmatter schema, for example `t.Object({ title: t.String(), date: t.Date() })`. */
  readonly schema?: TSchema;
  /** The frontmatter key to sort by. Defaults to `date`. Sort with a function after loading for anything else. */
  readonly sort?: string;
  /** Defaults to `desc`, newest first. */
  readonly order?: "asc" | "desc";
  /** For reading time. Defaults to 200. */
  readonly wordsPerMinute?: number;
  /**
   * A glob of the files to include, relative to the collection folder (and to each language folder with `i18n`).
   * Defaults to `"**\/*.md"`, every `.md` file below it; `"*.md"` keeps only the top level, `"2026/*.md"` one folder.
   */
  readonly pattern?: string;
  /**
   * One folder per language (decision 0922): `articles/en/kiln.md`, `articles/fr/kiln.md`. `content("articles")`
   * answers the entries of the request's language, with the language folder left out of `slug`, and each entry's
   * `locale` and `locales` (the languages that have a file with its slug). Needs `i18n` in the config.
   */
  readonly i18n?: boolean;
  /**
   * Lets raw HTML in this collection's Markdown through, also when the files are imported or routed. Only for
   * Markdown you wrote yourself, never for user content.
   */
  readonly allowHtml?: boolean;
}

/**
 * The `content` option: the content directory and its collections.
 *
 * @example
 * ```ts
 * defineConfig({ secret, content: { collections: { blog: { schema: t.Object({ title: t.String() }) } } } });
 * ```
 */
export interface ContentConfig {
  /** The content directory, relative to the project root. Defaults to `app/content`. */
  readonly dir?: string;
  /** Collections by folder name. A folder without an entry here is still a collection, without a schema. */
  readonly collections?: Readonly<Record<string, CollectionConfig>>;
}
