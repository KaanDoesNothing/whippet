/**
 * `content("blog")`: a collection of the running app, configured by `whippet.config.ts` (decision 0163).
 *
 * The plugin records the project root and the `content` option when it is created, so a `@route` load can name a
 * collection without knowing where the project lives. Entries are read once per process and kept: in production
 * the files never change, and `whippet dev` starts a new process after every change.
 */
import { resolve } from "node:path";
import type { TSchema } from "elysia";
import type { CollectionConfig, ContentConfig } from "./config";
import type { EntryData } from "./collection";
import type { ContentEntry } from "./entry";
import { DEFAULT_CONTENT_DIR, type MarkdownConfig } from "../settings";

/**
 * Frontmatter types of the project's collections, by name. Applications describe them by augmenting this
 * interface, so `content("blog")` is typed without repeating the schema.
 *
 * @example
 * ```ts
 * declare module "whippet-lang/content" {
 *   interface ContentCollections {
 *     blog: Static<typeof blogSchema>;
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- empty on purpose: applications fill it through declaration merging.
export interface ContentCollections {}

/**
 * The entry data of the collection `Name`: its type from {@link ContentCollections}, or plain frontmatter.
 *
 * @example
 * ```ts
 * type Post = CollectionData<"blog">;
 * ```
 */
export type CollectionData<Name extends string> = Name extends keyof ContentCollections
  ? ContentCollections[Name]
  : Readonly<Record<string, unknown>>;

/**
 * What the plugin records for {@link content}.
 *
 * @example
 * ```ts
 * const setup: ContentSetup = { root: process.cwd(), content: {}, markdown: {} };
 * ```
 */
export interface ContentSetup {
  /** The project root; the content directory is relative to it. */
  readonly root: string;
  readonly content: ContentConfig;
  readonly markdown: MarkdownConfig;
}

let setup: ContentSetup = { root: process.cwd(), content: {}, markdown: {} };
const cache = new Map<string, Promise<ContentEntry<unknown>[]>>();

/**
 * Records where collections live; the `whippet()` plugin calls it. Forgets entries read before.
 *
 * @example
 * ```ts
 * configureContent({ root: "/repo/site", content: { dir: "content" }, markdown: {} });
 * ```
 */
export function configureContent(next: ContentSetup): void {
  setup = next;
  cache.clear();
}

/**
 * The content directory of the running app, absolute.
 *
 * @example
 * ```ts
 * contentDir(); // "/repo/site/app/content"
 * ```
 */
export function contentDir(): string {
  return resolve(setup.root, setup.content.dir ?? DEFAULT_CONTENT_DIR);
}

async function read(name: string, config: CollectionConfig): Promise<ContentEntry<unknown>[]> {
  const { schema, sort, order, wordsPerMinute, pattern, allowHtml } = config;
  // Loaded on first use: it brings the Markdown compiler, which an app without collections never needs.
  const { loadCollection } = await import("./load");
  const { layeredDirs } = await import("../modules/layer-dirs");
  // With the content of the layers the project extends, the project winning by file (decision 0484).
  return loadCollection(layeredDirs(setup.root, contentDir()), name, {
    ...(schema === undefined ? {} : { schema }),
    ...(sort === undefined ? {} : { sort }),
    ...(order === undefined ? {} : { order }),
    ...(wordsPerMinute === undefined ? {} : { wordsPerMinute }),
    ...(pattern === undefined ? {} : { pattern }),
    allowHtml: allowHtml ?? setup.markdown.allowHtml ?? false,
  });
}

/**
 * The entries of the collection `name` (the folder `<content dir>/<name>`), validated against the schema the
 * config gives it, sorted, and typed through {@link ContentCollections}. Passing options replaces the config's
 * for this call and types the entries by their own `schema`. Throws `CollectionError` listing every invalid
 * file.
 *
 * @example
 * ```pug
 * @import
 *   import { content } from "whippet-lang/content"
 * @route
 *   load posts = content("blog")
 *
 * @for post in posts key post.slug
 *   a(href="/blog/{post.slug}") {post.data.title}
 * ```
 */
export function content<Name extends string>(name: Name): Promise<ContentEntry<CollectionData<Name>>[]>;
export function content<Schema extends TSchema | undefined = undefined>(
  name: string,
  options: Omit<CollectionConfig, "schema"> & { readonly schema?: Schema },
): Promise<ContentEntry<EntryData<Schema>>[]>;
export function content(name: string, options?: CollectionConfig): Promise<ContentEntry<unknown>[]> {
  if (options !== undefined) return read(name, options);
  let found = cache.get(name);
  if (found === undefined) {
    found = read(name, setup.content.collections?.[name] ?? {});
    cache.set(name, found);
    found.catch(() => cache.delete(name));
  }
  return found;
}
