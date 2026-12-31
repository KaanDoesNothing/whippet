/**
 * `cached()` (decision 0406): a function whose results are kept in storage for `maxAge`, computed once per key at
 * a time however many requests ask together, and served stale while a fresh value is computed in the background
 * (stale-while-revalidate). Whole-page caching from route rules uses the same core, {@link cachedValue}.
 */
import { parseDuration, type DurationString } from "../session/duration";
import { normalizeKey } from "./driver";
import { storage as appStorage } from "./registry";
import { isStorable, isStoredResponse, restoreResponse, storeResponse } from "./response";
import type { Storage } from "./storage";
import { logger } from "../log/index";
import { purgeTags } from "../server/cache-tags";
import { traceCache } from "../telemetry/instrument";

/** How a cached call was answered: from a fresh entry, a stale one (refreshing behind it), or by computing. */
export type CacheState = "hit" | "stale" | "miss" | "bypass";

interface Entry {
  readonly value: unknown;
  readonly createdAt: number;
  /** Epoch ms after which the entry is stale; `null` never. */
  readonly expiresAt: number | null;
}

/**
 * Options of {@link cachedValue}.
 *
 * @example
 * ```ts
 * const options: CacheValueOptions = { maxAge: 60, swr: true, staleMaxAge: null };
 * ```
 */
export interface CacheValueOptions {
  /** Seconds an entry stays fresh; `null` until it is invalidated. */
  readonly maxAge: number | null;
  /** Serve a stale entry at once and refresh it in the background. */
  readonly swr: boolean;
  /** Seconds a stale entry may still be served; `null` without limit. Only with `swr`. */
  readonly staleMaxAge: number | null;
  /** Whether a computed value may be stored. Defaults to always. */
  readonly shouldStore?: (value: unknown) => boolean;
  /** Receives errors of background refreshes and of the storage itself. Defaults to the app's logger (decision 0583). */
  readonly log?: (error: unknown, key: string) => void;
  /** The cache's name in spans and metrics: the `cached()` function's name, or `page` (decision 0728). */
  readonly name?: string;
}

/** Computations in flight by full key, so concurrent callers share one (request coalescing). */
const inflight = new Map<string, Promise<unknown>>();

function logError(error: unknown, key: string): void {
  logger().error("cache failed", { key, error });
}

function isEntry(value: unknown): value is Entry {
  return typeof value === "object" && value !== null && "value" in value && "createdAt" in value;
}

/**
 * Reads `key` from `store`, or computes it with `compute`, stores and returns it. One computation per key runs
 * at a time in this process; callers that arrive meanwhile wait for it. A storage that fails (a Redis outage)
 * is logged and the value computed without caching, so the cache never takes the site down.
 *
 * @example
 * ```ts
 * const { value, state } = await cachedValue(storage("cache"), "stats", () => countVisits(), {
 *   maxAge: 60, swr: true, staleMaxAge: null,
 * });
 * ```
 */
export async function cachedValue(
  store: Storage,
  key: string,
  compute: () => Promise<unknown>,
  options: CacheValueOptions,
): Promise<{ readonly value: unknown; readonly state: CacheState }> {
  // A span per lookup and the lookups counter by result, from which the hit ratio follows (decision 0728).
  return traceCache(options.name ?? key.split(":")[0] ?? "cache", async (report) => {
    const found = await lookup(store, key, compute, options);
    report(found.state);
    return found;
  });
}

async function lookup(
  store: Storage,
  key: string,
  compute: () => Promise<unknown>,
  options: CacheValueOptions,
): Promise<{ readonly value: unknown; readonly state: CacheState }> {
  const log = options.log ?? logError;
  let entry: unknown = null;
  let storageWorks = true;
  try {
    entry = await store.get(key);
  } catch (error) {
    log(error, key);
    storageWorks = false;
  }
  const now = Date.now();
  if (isEntry(entry)) {
    if (entry.expiresAt === null || now < entry.expiresAt) return { value: entry.value, state: "hit" };
    const staleUntil = options.staleMaxAge === null ? Infinity : entry.expiresAt + options.staleMaxAge * 1000;
    if (options.swr && now < staleUntil) {
      void refresh(store, key, compute, options).catch((error: unknown) => {
        log(error, key);
      });
      return { value: entry.value, state: "stale" };
    }
  }
  const value = await refresh(store, key, compute, storageWorks ? options : null);
  return { value, state: "miss" };
}

/** Computes and stores `key`, sharing a computation already in flight. `options` is `null` to skip storing. */
function refresh(
  store: Storage,
  key: string,
  compute: () => Promise<unknown>,
  options: CacheValueOptions | null,
): Promise<unknown> {
  const running = inflight.get(key);
  if (running !== undefined) return running;
  const run = (async () => {
    const value = await compute();
    if (options !== null && (options.shouldStore?.(value) ?? true)) {
      const now = Date.now();
      const expiresAt = options.maxAge === null ? null : now + options.maxAge * 1000;
      // Storage drops the entry once it can no longer be served, stale or not.
      const ttl =
        options.maxAge === null || (options.swr && options.staleMaxAge === null)
          ? undefined
          : options.maxAge + (options.swr ? (options.staleMaxAge ?? 0) : 0);
      const entry: Entry = { value, createdAt: now, expiresAt };
      try {
        await store.set(key, entry, ttl === undefined ? {} : { maxAge: Math.max(1, Math.ceil(ttl)) });
      } catch (error) {
        (options.log ?? logError)(error, key);
      }
    }
    return value;
  })();
  inflight.set(key, run);
  const done = (): void => {
    inflight.delete(key);
  };
  run.then(done, done);
  return run;
}

/**
 * Options of {@link cached}.
 *
 * @example
 * ```ts
 * const options: CachedOptions<[string]> = { name: "user", maxAge: "5m", key: (id) => id };
 * ```
 */
export interface CachedOptions<Args extends readonly unknown[]> {
  /** Groups the entries, for {@link invalidate}. Defaults to the function's name; required for anonymous ones. */
  readonly name?: string;
  /** How long a result stays fresh: seconds or a string such as `"10m"`. Defaults to 60 seconds. */
  readonly maxAge?: number | DurationString;
  /** Serve a stale result at once while a fresh one is computed. Defaults to `true`. */
  readonly swr?: boolean;
  /** How long a stale result may still be served. Without limit by default. */
  readonly staleMaxAge?: number | DurationString;
  /**
   * The cache key of a call. By default a hash of the arguments, or for a call whose first argument is a request
   * or has one (`{ request }`, as API handlers and loads receive): its method, path and query.
   */
  readonly key?: (...args: Args) => string;
  /**
   * Request headers that make a difference to the result, added to the default key: `["accept-language"]`.
   * Naming `cookie` or `authorization` caches per visitor.
   */
  readonly varies?: readonly string[];
  /** The storage mount entries live in. Defaults to `"cache"`. */
  readonly storage?: string;
  /** Skip the cache for this call (compute, never store). */
  readonly bypass?: (...args: Args) => boolean;
  /** Whether a result may be stored, for example not when it is empty. Defaults to always. */
  readonly shouldStore?: (value: unknown) => boolean;
}

/**
 * A cached function: same arguments and result as the original, plus `invalidate`.
 *
 * @example
 * ```ts
 * const getUser: Cached<[string], User> = cached(loadUser, { maxAge: "5m" });
 * await getUser.invalidate("42");
 * ```
 */
export type Cached<Args extends readonly unknown[], Result> = ((...args: Args) => Promise<Result>) & {
  /** Removes the entry of these arguments, or every entry of the function when called without any. */
  readonly invalidate: (...args: Args | []) => Promise<void>;
};

function requestOf(value: unknown): Request | null {
  if (value instanceof Request) return value;
  if (typeof value === "object" && value !== null) {
    const request: unknown = Reflect.get(value, "request");
    if (request instanceof Request) return request;
  }
  return null;
}

function hash(text: string): string {
  return Bun.hash(text).toString(36);
}

/**
 * The default key of a request: method, path and sorted query, plus the `varies` headers.
 *
 * @example
 * ```ts
 * requestKey(new Request("http://x/a?b=2&a=1"), []); // "GET /a?a=1&b=2"
 * ```
 */
export function requestKey(request: Request, varies: readonly string[]): string {
  const url = new URL(request.url);
  url.searchParams.sort();
  const query = url.searchParams.toString();
  const extra = varies.map((name) => `\n${name.toLowerCase()}: ${request.headers.get(name) ?? ""}`).join("");
  return `${request.method} ${url.pathname}${query === "" ? "" : `?${query}`}${extra}`;
}

/** Whether a request carries credentials, so a default key would mix up visitors. */
function isPersonal(request: Request, varies: readonly string[]): boolean {
  const named = new Set(varies.map((name) => name.toLowerCase()));
  return (
    (request.headers.has("cookie") && !named.has("cookie")) ||
    (request.headers.has("authorization") && !named.has("authorization"))
  );
}

function argsKey(name: string, args: readonly unknown[]): string {
  try {
    return hash(JSON.stringify(args));
  } catch {
    throw new TypeError(`whippet: cached(${name}): the arguments are not JSON. Pass a \`key\` option.`);
  }
}

function seconds(value: number | DurationString | undefined, fallback: number | null, option: string): number | null {
  return value === undefined ? fallback : parseDuration(value, option);
}

/**
 * Wraps `fn` so its results are cached in storage (mount `cache` by default) for `maxAge`, with one computation
 * per key at a time and stale-while-revalidate. Results must be JSON values or a `Response`. A call whose request
 * carries a cookie or an `Authorization` header is not cached unless `key` or `varies` says how it differs, so
 * one visitor's data never reaches another.
 *
 * @example
 * ```ts
 * import { cached } from "whippet-lang/storage";
 *
 * export const GET = cached(async ({ query }) => searchProducts(query.q), { name: "search", maxAge: "10m" });
 * ```
 */
export function cached<Args extends readonly unknown[], Result>(
  fn: (...args: Args) => Result | Promise<Result>,
  options: CachedOptions<Args> = {},
): Cached<Args, Result> {
  const name = options.name ?? fn.name;
  if (name === "") throw new TypeError("whippet: cached(): an anonymous function needs a `name` option.");
  const maxAge = seconds(options.maxAge, 60, `cached(${name}) maxAge`);
  const staleMaxAge = seconds(options.staleMaxAge, null, `cached(${name}) staleMaxAge`);
  const varies = options.varies ?? [];
  const group = `functions:${normalizeKey(name)}`;
  const store = (): Storage => appStorage(options.storage ?? "cache");
  const keyOf = (args: Args): string | null => {
    if (options.key !== undefined) return `${group}:${normalizeKey(options.key(...args))}`;
    const request = requestOf(args[0]);
    if (request === null) return `${group}:${argsKey(name, args)}`;
    return isPersonal(request, varies) ? null : `${group}:${hash(requestKey(request, varies))}`;
  };
  const call = async (...args: Args): Promise<Result> => {
    const key = options.bypass?.(...args) === true ? null : keyOf(args);
    if (key === null) return fn(...args);
    const compute = async (): Promise<unknown> => {
      const value: unknown = await fn(...args);
      // Wrapped in an array so `undefined` and functions become `null`, as they would inside any JSON value.
      if (!(value instanceof Response)) return (JSON.parse(JSON.stringify([value])) as unknown[])[0];
      return isStorable(value) ? { response: await storeResponse(value) } : { uncacheable: value };
    };
    const shouldStore = (value: unknown): boolean =>
      !(typeof value === "object" && value !== null && "uncacheable" in value) &&
      (options.shouldStore?.(value) ?? true);
    const { value } = await cachedValue(store(), key, compute, {
      maxAge,
      swr: options.swr ?? true,
      staleMaxAge,
      shouldStore,
      name,
    });
    // A JSON value round-tripped through JSON.stringify, or a stored response; `Result` is what `fn` returned.
    if (typeof value === "object" && value !== null) {
      const response: unknown = Reflect.get(value, "response");
      if (isStoredResponse(response)) return restoreResponse(response) as Result;
      const own: unknown = Reflect.get(value, "uncacheable");
      if (own instanceof Response) return own as Result;
    }
    return value as Result;
  };
  const invalidateOne = async (...args: Args | []): Promise<void> => {
    if (args.length === 0) {
      await store().clear(group);
      return;
    }
    // `args` is non-empty here, so it is the function's own argument list.
    const key = keyOf(args as Args);
    if (key !== null) await store().remove(key);
  };
  return Object.assign(call, { invalidate: invalidateOne });
}

/**
 * Removes cached entries by name: every entry of the `cached()` function called `name`, or the one whose `key`
 * option returned `key`. `invalidate("pages")` drops every page cached by route rules, and
 * `invalidate("pages", "/blog/hello")` one page with all its query strings. Without `key`, `name` is also purged as
 * a cache tag: pages tagged with it leave the page cache and the configured CDN (decision 0744).
 *
 * @example
 * ```ts
 * import { invalidate } from "whippet-lang/storage";
 *
 * await invalidate("products");
 * await invalidate("pages", "/blog/hello");
 * ```
 */
export async function invalidate(
  name: string,
  key?: string,
  options: { readonly storage?: string } = {},
): Promise<void> {
  const store = appStorage(options.storage ?? "cache");
  if (name === "pages") {
    await store.clear(key === undefined ? "pages" : `pages:${pageGroup(key)}`);
    return;
  }
  const group = `functions:${normalizeKey(name)}`;
  if (key !== undefined) {
    await store.remove(`${group}:${normalizeKey(key)}`);
    return;
  }
  await store.clear(group);
  // `name` is a cache tag too: the pages tagged with it go, here and at the CDN (decision 0744).
  await purgeTags([name]);
}

/**
 * The storage group of a page path: entries for `/blog/hello?page=2` live under `pages:<group of /blog/hello>`,
 * so invalidating a path drops all its query strings.
 *
 * @example
 * ```ts
 * pageGroup("/blog/hello"); // "1x9k2..."
 * ```
 */
export function pageGroup(path: string): string {
  return hash(path);
}
