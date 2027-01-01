/**
 * Content collections: Markdown files as typed, sorted entries for listing pages (decisions 0144 and 0163).
 *
 * @example
 * ```ts
 * import { content, tableOfContents } from "whippet-lang/content";
 *
 * const posts = await content("blog"); // the collection configured in whippet.config.ts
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
export { configureContent, content, contentDir } from "./registry";
export type { CollectionData, ContentCollections, ContentSetup } from "./registry";
export type { CollectionConfig, ContentConfig } from "./config";
export { FEED_TYPES, feed, renderEntry } from "./feed";
export type { FeedItem, FeedOptions } from "./feed";
export { renderMarkdown } from "./markdown";
export type { RenderMarkdownOptions } from "./markdown";
