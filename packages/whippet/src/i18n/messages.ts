/**
 * Message catalogs (decision 0292): `<locale>.json` or `<locale>.ts` in the messages directory, nested objects of
 * strings. Each catalog is imported once, on the first request that needs it, and every message is parsed then,
 * so a broken message is reported with its locale and key. Imported rather than read, so `whippet build` can bundle
 * the catalogs like templates and a `.ts` catalog may compute its messages.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { MessageSyntaxError, parseMessage, type MessagePart } from "./format";

/**
 * A loaded catalog: every message by its dotted key, parsed.
 *
 * @example
 * ```ts
 * const catalog: Catalog = new Map([["home.title", parseMessage("Welcome")]]);
 * ```
 */
export type Catalog = ReadonlyMap<string, readonly MessagePart[]>;

/** The file extensions a catalog may have, in the order they are looked for. */
export const CATALOG_EXTENSIONS = [".json", ".ts", ".js"] as const;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Flattens a nested catalog object into dotted keys and parses every message.
 *
 * @example
 * ```ts
 * flattenCatalog({ home: { title: "Welcome" } }, "en.json").get("home.title"); // [{ kind: "text", ... }]
 * ```
 */
export function flattenCatalog(messages: unknown, file: string): Catalog {
  const out = new Map<string, readonly MessagePart[]>();
  const walk = (value: unknown, prefix: string): void => {
    if (!isRecord(value)) {
      throw new Error(`${file}: ${prefix === "" ? "the catalog" : `"${prefix}"`} must be an object of messages.`);
    }
    for (const [key, item] of Object.entries(value)) {
      if (key === "" || key.includes(".")) {
        throw new Error(
          `${file}: the key ${JSON.stringify(key)} may not be empty or contain ".", which separates keys.`,
        );
      }
      const path = prefix === "" ? key : `${prefix}.${key}`;
      if (typeof item === "string") {
        try {
          out.set(path, parseMessage(item));
        } catch (error) {
          if (!(error instanceof MessageSyntaxError)) throw error;
          throw new Error(`${file}: "${path}": ${error.message}`, { cause: error });
        }
      } else walk(item, path);
    }
  };
  walk(messages, "");
  return out;
}

/**
 * The catalog file of `locale` in `dir`, or `null` when there is none.
 *
 * @example
 * ```ts
 * catalogFile("/repo/site/app/locales", "de"); // "/repo/site/app/locales/de.json"
 * ```
 */
export function catalogFile(dir: string, locale: string): string | null {
  for (const extension of CATALOG_EXTENSIONS) {
    const file = join(dir, `${locale}${extension}`);
    if (existsSync(file)) return file;
  }
  return null;
}

/**
 * Loads catalogs on demand and keeps them for the life of the app; `whippet dev` restarts the server when a file
 * changes. A failed load is retried on the next request. Given several folders (the layers', decision 0484), a
 * locale's catalogs are merged key by key, a later folder's message winning.
 *
 * @example
 * ```ts
 * const catalogs = catalogLoader("/repo/site/app/locales");
 * const de = await catalogs("de");
 * ```
 */
export function catalogLoader(dir: string | readonly string[]): (locale: string) => Promise<Catalog> {
  const dirs = typeof dir === "string" ? [dir] : dir;
  const cache = new Map<string, Promise<Catalog>>();
  const loadOne = async (folder: string, locale: string): Promise<Catalog> => {
    const file = catalogFile(folder, locale);
    // A locale without a catalog falls back to the default locale's messages, key by key.
    if (file === null) return new Map();
    const module: unknown = await import(pathToFileURL(file).href);
    const messages = isRecord(module) ? (module.default ?? module) : module;
    return flattenCatalog(messages, file);
  };
  const load = async (locale: string): Promise<Catalog> => {
    const catalogs = await Promise.all(dirs.map((folder) => loadOne(folder, locale)));
    if (catalogs.length === 1 && catalogs[0] !== undefined) return catalogs[0];
    return new Map(catalogs.flatMap((catalog) => [...catalog]));
  };
  return (locale) => {
    let found = cache.get(locale);
    if (found === undefined) {
      found = load(locale);
      cache.set(locale, found);
      const pending = found;
      pending.catch(() => {
        if (cache.get(locale) === pending) cache.delete(locale);
      });
    }
    return found;
  };
}

/**
 * The project-relative paths of the catalogs under `app/locales`, which `whippet build` bundles like templates.
 *
 * @example
 * ```ts
 * localeFiles("/repo/site"); // ["app/locales/de.json", "app/locales/en.json"]
 * ```
 */
export function localeFiles(root: string): string[] {
  const dir = join(root, "app", "locales");
  if (!existsSync(dir)) return [];
  const glob = new Bun.Glob(`*{${CATALOG_EXTENSIONS.join(",")}}`);
  // Only files named like a locale tag: a helper such as `types.ts` next to the catalogs is not a catalog.
  return [...glob.scanSync({ cwd: dir })]
    .filter((name) => /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*\.(?:json|ts|js)$/.test(name))
    .sort()
    .map((name) => `app/locales/${name}`);
}
