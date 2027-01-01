/**
 * `content("blog")`: a collection of the running app, configured by `whippet.config.ts` (decision 0163).
 *
 * The plugin records the project root and the `content` option when it is created, so a `@route` load can name a
 * collection without knowing where the project lives. Entries are read once per process and kept: in production
 * the files never change, and `whippet dev` starts a new process after every change.
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { currentLocale } from "../i18n/context";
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
  /** The site's languages, for collections with `i18n: true` (decision 0922). */
  readonly i18n?: { readonly locales: readonly string[]; readonly defaultLocale: string } | null;
}

let setup: ContentSetup = { root: process.cwd(), content: {}, markdown: {} };
const cache = new Map<string, Promise<ContentEntry<unknown>[]>>();
const translated = new Map<string, Promise<ReadonlyMap<string, ContentEntry<unknown>[]>>>();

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
  translated.clear();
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

/**
 * Every language's entries of a collection with `i18n: true` (decision 0922): each language folder is read as a
 * collection of its own, so slugs, sorting and validation work per language; then each entry learns which
 * languages have its slug. A file outside the language folders fails, so a misplaced translation cannot hide.
 */
async function readTranslated(
  name: string,
  config: CollectionConfig,
): Promise<ReadonlyMap<string, ContentEntry<unknown>[]>> {
  const i18n = setup.i18n;
  if (i18n === undefined || i18n === null) {
    throw new TypeError(
      `content("${name}"): the collection has i18n: true, but whippet.config.ts has no i18n. Add i18n: { locales, defaultLocale }, or remove i18n from the collection.`,
    );
  }
  const { layeredDirs } = await import("../modules/layer-dirs");
  const dirs = layeredDirs(setup.root, contentDir());
  const stray: string[] = [];
  for (const dir of dirs) {
    if (!existsSync(join(dir, name))) continue;
    for (const path of await Array.fromAsync(new Bun.Glob("**/*.md").scan({ cwd: join(dir, name) }))) {
      const folder = path.replaceAll("\\", "/").split("/")[0] ?? "";
      if (!i18n.locales.includes(folder)) stray.push(`${name}/${path.replaceAll("\\", "/")}`);
    }
  }
  if (stray.length > 0) {
    throw new TypeError(
      `content("${name}"): ${stray.join(", ")} ${stray.length === 1 ? "is" : "are"} not in a language folder. Move each file to ${name}/<locale>/ (${i18n.locales.join(", ")}).`,
    );
  }
  const byLocale = new Map<string, ContentEntry<unknown>[]>();
  for (const locale of i18n.locales) byLocale.set(locale, await read(`${name}/${locale}`, config));
  const locales = (slug: string): string[] =>
    i18n.locales.filter((locale) => byLocale.get(locale)?.some((entry) => entry.slug === slug) === true);
  for (const [locale, entries] of byLocale) {
    byLocale.set(
      locale,
      entries.map((entry) => ({ ...entry, locale, locales: locales(entry.slug) })),
    );
  }
  return byLocale;
}

/** The entries of `name` in `locale`, read once per process. */
function inLocale(
  name: string,
  config: CollectionConfig,
  locale: string | undefined,
): Promise<ContentEntry<unknown>[]> {
  let found = translated.get(name);
  if (found === undefined) {
    found = readTranslated(name, config);
    translated.set(name, found);
    found.catch(() => translated.delete(name));
  }
  return found.then((byLocale) => {
    const wanted = locale ?? currentLocale()?.locale ?? setup.i18n?.defaultLocale ?? "";
    const entries = byLocale.get(wanted);
    if (entries === undefined) {
      throw new TypeError(`content("${name}", "${wanted}"): "${wanted}" is not one of the site's locales.`);
    }
    return entries;
  });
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
 * file. In a collection with `i18n: true` it answers the entries of the request's language (the default language
 * outside a request), or of the language given as the second argument (decision 0922).
 *
 * @example
 * ```pug
 * @import
 *   import { content } from "whippet-lang/content"
 * @route
 *   load posts = content("blog")
 *   load french = content("articles", "fr")
 *
 * @for post in posts key post.slug
 *   a(href="/blog/{post.slug}") {post.data.title}
 * ```
 */
export function content<Name extends string>(
  name: Name,
  locale?: string,
): Promise<ContentEntry<CollectionData<Name>>[]>;
export function content<Schema extends TSchema | undefined = undefined>(
  name: string,
  options: Omit<CollectionConfig, "schema"> & { readonly schema?: Schema },
): Promise<ContentEntry<EntryData<Schema>>[]>;
export function content(name: string, options?: CollectionConfig | string): Promise<ContentEntry<unknown>[]> {
  const config = typeof options === "object" ? options : (setup.content.collections?.[name] ?? {});
  if (config.i18n === true) return inLocale(name, config, typeof options === "string" ? options : undefined);
  if (typeof options === "string") {
    throw new TypeError(
      `content("${name}", "${options}"): only a collection with i18n: true has languages. Set it in whippet.config.ts, or leave the language out.`,
    );
  }
  if (options !== undefined) return read(name, options);
  let found = cache.get(name);
  if (found === undefined) {
    found = read(name, setup.content.collections?.[name] ?? {});
    cache.set(name, found);
    found.catch(() => cache.delete(name));
  }
  return found;
}
