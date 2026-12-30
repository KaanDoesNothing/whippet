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
  /** Files to include, relative to the collection folder. Defaults to every `.md` file below it. */
  readonly pattern?: string;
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
