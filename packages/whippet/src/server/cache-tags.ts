/**
 * Cache tags (decisions 0743 and 0744): a response is tagged with its route rule's `tags` and the names of the models
 * the request read, sent as `Surrogate-Key` (Fastly) and `Cache-Tag` (Cloudflare) when the config has `cdn`.
 * Purging a tag, through `invalidate("posts")` or a write to the `posts` model, removes the pages the built-in page
 * cache stored with it and calls the configured CDN purger with it.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { logger } from "../log/index";
import { storage as appStorage } from "../storage/registry";
import { traced } from "../telemetry/instrument";

/**
 * A response header that carries cache tags.
 *
 * @example
 * ```ts
 * const header: CacheTagHeader = "cache-tag"; // the header Cloudflare reads
 * ```
 */
export type CacheTagHeader = "surrogate-key" | "cache-tag" | "cdn-tag";

/**
 * The `cdn` option: cache tag headers on responses, and what purging a tag does at the CDN.
 *
 * @example
 * ```ts
 * const cdn: CdnOptions = {
 *   purge: async (tags) => {
 *     await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
 *       method: "POST",
 *       headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
 *       body: JSON.stringify({ tags }),
 *     });
 *   },
 * };
 * ```
 */
export interface CdnOptions {
  /**
   * Called with the tags to purge after `invalidate(tag)` and after writes to a model. It may throw: the error is
   * logged and the write or `invalidate()` still succeeds.
   */
  readonly purge?: (tags: readonly string[]) => Promise<void>;
  /**
   * Headers the tags go in: `"surrogate-key"` (Fastly, space separated), `"cache-tag"` (Cloudflare, comma
   * separated), `"cdn-tag"` (Bunny, comma separated). Defaults to `["surrogate-key", "cache-tag"]`.
   */
  readonly headers?: readonly CacheTagHeader[];
}

/** The `cdn` option after checking. */
export interface ResolvedCdn {
  readonly purge: ((tags: readonly string[]) => Promise<void>) | null;
  readonly headers: readonly CacheTagHeader[];
}

const HEADERS: readonly CacheTagHeader[] = ["surrogate-key", "cache-tag", "cdn-tag"];

/**
 * Checks the `cdn` option: `true` sends the default headers, an object customizes them and adds a purger.
 *
 * @example
 * ```ts
 * cdnConfig({ headers: ["cache-tag"] }); // { purge: null, headers: ["cache-tag"] }
 * ```
 */
export function cdnConfig(value: unknown): ResolvedCdn | null {
  if (value === undefined || value === false) return null;
  const options: object = value === true ? {} : typeof value === "object" && value !== null ? value : {};
  if (value !== true && (typeof value !== "object" || value === null)) {
    throw new TypeError("whippet: cdn: must be true or an object. Write cdn: { purge: async (tags) => {} }.");
  }
  const purge: unknown = Reflect.get(options, "purge");
  if (purge !== undefined && typeof purge !== "function") {
    throw new TypeError("whippet: cdn.purge: must be a function. Write purge: async (tags) => { ... }.");
  }
  const headers: unknown = Reflect.get(options, "headers") ?? ["surrogate-key", "cache-tag"];
  if (!Array.isArray(headers) || !headers.every((name) => HEADERS.includes(name as CacheTagHeader))) {
    throw new TypeError(
      'whippet: cdn.headers: must be a list of "surrogate-key", "cache-tag" and "cdn-tag". Remove the others.',
    );
  }
  return {
    // Checked to be a function above; its arguments are the caller's promise.
    purge: purge === undefined ? null : (purge as (tags: readonly string[]) => Promise<void>),
    // Checked against HEADERS above.
    headers: headers as readonly CacheTagHeader[],
  };
}

let cdn: ResolvedCdn | null = null;

/**
 * Sets the CDN settings of the app; the plugin calls it at startup. `null` turns tag headers and CDN purging off.
 *
 * @example
 * ```ts
 * configureCdn(cdnConfig(options.cdn));
 * ```
 */
export function configureCdn(value: ResolvedCdn | null): void {
  cdn = value;
}

const reads = new AsyncLocalStorage<Set<string>>();

/**
 * Records a tag for the response being made, such as the name of a model a query read. Outside a tagged request
 * it does nothing.
 *
 * @example
 * ```ts
 * noteTag("posts");
 * ```
 */
export function noteTag(tag: string): void {
  reads.getStore()?.add(tag);
}

/** Tags of responses, for the page cache's index. */
const responseTags = new WeakMap<Response, readonly string[]>();

/**
 * The tags a response was made with, or none.
 *
 * @example
 * ```ts
 * tagsOf(response); // ["blog", "posts"]
 * ```
 */
export function tagsOf(response: Response): readonly string[] {
  return responseTags.get(response) ?? [];
}

/** Characters a tag keeps; anything else becomes `-`, so a tag never breaks a header or a storage key. */
const unsafe = /[^\w.:-]/g;

/** The most bytes of tags in one header: Bunny truncates at 1024, and long headers trouble some proxies. */
const MAX_HEADER = 1024;

function headerValue(tags: readonly string[], separator: string): string {
  let value = "";
  for (const tag of tags) {
    const next = value === "" ? tag : value + separator + tag;
    if (next.length > MAX_HEADER) break;
    value = next;
  }
  return value;
}

/**
 * Runs `compute` collecting the tags of what it reads, then adds `ruleTags` and the reads to the response: in the
 * configured headers when the config has `cdn`, and for the page cache's index always.
 *
 * @example
 * ```ts
 * const response = await withCacheTags(["blog"], () => answerPage(entry, input));
 * ```
 */
export async function withCacheTags(ruleTags: readonly string[], compute: () => Promise<Response>): Promise<Response> {
  const found = new Set<string>(ruleTags);
  const response = await reads.run(found, compute);
  if (found.size === 0) return response;
  const tags = [...found].map((tag) => tag.replace(unsafe, "-"));
  responseTags.set(response, tags);
  for (const name of cdn?.headers ?? []) {
    response.headers.set(name, headerValue(tags, name === "surrogate-key" ? " " : ","));
  }
  return response;
}

/** The storage key of a page cache entry's index record under `tag`. */
function indexBase(tag: string): string {
  return `tags:${tag.replace(unsafe, "-")}`;
}

/**
 * Records that the page cache stored `key` for a response tagged `tags`, so purging a tag finds it.
 *
 * @example
 * ```ts
 * await indexTags(store, "pages:abc:def", ["posts"]);
 * ```
 */
export async function indexTags(
  store: { set(key: string, value: unknown): Promise<void> },
  key: string,
  tags: readonly string[],
): Promise<void> {
  for (const tag of tags) await store.set(`${indexBase(tag)}:${Bun.hash(key).toString(36)}`, key);
}

/**
 * Purges `tags`: removes the pages the page cache stored with any of them and calls the CDN purger. Failures are
 * logged, never thrown, because the data changed already.
 *
 * @example
 * ```ts
 * await purgeTags(["posts"]);
 * ```
 */
export async function purgeTags(tags: readonly string[]): Promise<void> {
  const clean = [...new Set(tags.map((tag) => tag.replace(unsafe, "-")))];
  if (clean.length === 0) return;
  await traced("cache.purge", { "whippet.cache.tags": clean.join(" ") }, async () => {
    try {
      const store = appStorage("cache");
      for (const tag of clean) {
        const base = indexBase(tag);
        for (const entry of await store.keys(base)) {
          const page: unknown = await store.get(entry);
          if (typeof page === "string") await store.remove(page);
        }
        await store.clear(base);
      }
    } catch (error) {
      logger().error("page cache purge failed", { tags: clean, error });
    }
    const purge = cdn?.purge;
    if (purge === undefined || purge === null) return;
    try {
      await purge(clean);
    } catch (error) {
      logger().error("CDN purge failed", { tags: clean, error });
    }
  });
}
