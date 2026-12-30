/**
 * Content collections: Markdown files as typed, sorted entries for listing pages (decision 0144).
 *
 * @example
 * ```ts
 * import { t } from "elysia";
 * import { loadCollection, tableOfContents } from "whippet-lang/content";
 *
 * const posts = await loadCollection("app/content", "blog", { schema: t.Object({ title: t.String(), date: t.Date() }) });
 * const toc = tableOfContents(posts[0]!.headings);
 * ```
 */
export { collection, CollectionError } from "./collection";
export type { CollectionIssue, CollectionOptions, EntryData } from "./collection";
export { readingTime, slugFromPath, WORDS_PER_MINUTE } from "./entry";
export type { ContentEntry, ContentSource, MarkdownComponent } from "./entry";
export { loadCollection } from "./load";
export type { LoadCollectionOptions } from "./load";
export { tableOfContents } from "./toc";
export type { TocItem, TocOptions } from "./toc";
