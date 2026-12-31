/**
 * `fetch` lines on the server (decision 0503): like Nuxt's `useFetch`, a page's fetch runs while the page renders,
 * the page is rendered with the data, and the result goes into one JSON payload in the page, from which the
 * browser hydrates without a second request.
 *
 * A same-origin URL is answered by the app itself, in process, without a network round trip; other origins go
 * through the global `fetch` when the config lists them. Cookies reach a same-origin call only with
 * `credentials: "include"`. Outside a page request (a live action, a component rendered on its own), on pages
 * rendered for the browser only (`render: "client"`, decision 0506), and for `server: false`, `lazy: true` and
 * `immediate: false`, nothing is fetched here and the template renders `pending` (or the idle state).
 *
 * Each line has a time limit and a size limit (`fetch.timeout`, `fetch.maxSize`, decision 0816); the page's own
 * origin is `site.url`'s when it is set, never the request's `Host` header alone (decision 0817).
 */
import { keepDataScope } from "../data/scope";
import { DEFAULT_FETCH_MAX_SIZE, DEFAULT_FETCH_TIMEOUT } from "../fetch-config";
import { formatSize } from "./size";
import { within } from "./cancel";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  PAYLOAD_ID,
  fetchOptions,
  payloadKey,
  pick,
  timeoutMs,
  urlText,
  withBase,
  type FetchError,
  type PayloadEntry,
} from "../client/fetch-shared";
import { traceOutgoing } from "../telemetry/outgoing";

/**
 * What a `fetch` line gives the template, on the server and in the browser.
 *
 * @example
 * ```ts
 * const posts: FetchResult<Post[]> = await fetchData({ id: "app/pages/index", name: "posts", url: () => "/api/posts" });
 * ```
 */
export interface FetchResult<T> {
  data: T | null;
  pending: boolean;
  error: FetchError | null;
  /** In the browser, loads the data again. On the server it does nothing. */
  refresh(): Promise<void>;
}

/** The page request a fetch runs for, set by the page route (decision 0503). */
export interface FetchScope {
  readonly request: Request;
  /** Answers a same-origin request in process: the app's own handler. */
  readonly dispatch: (request: Request) => Promise<Response>;
  /** Other origins the config allows (`fetch.origins`), as origins (`https://api.example.com`). */
  readonly origins: readonly string[];
  /** `runtimeConfig.public.apiBase`, which relative URLs are joined to. */
  readonly apiBase: unknown;
  /** The page renders for the browser only: no fetch runs on the server (decision 0506). */
  readonly clientOnly: boolean;
  /**
   * The page's own origin, `site.url`'s (decision 0817): same-origin lines and relative URLs use it. Default: the
   * request's origin, which comes from its `Host` header.
   */
  readonly origin?: string;
  /**
   * Whether the request's own origin also counts as the page's when `origin` is set: on in development, so a line
   * written against `localhost` keeps working while `site.url` names the production host.
   */
  readonly requestOrigin?: boolean;
  /** Milliseconds a line may take, body included, unless it sets `timeout`. Default 10 s (decision 0816). */
  readonly timeout?: number;
  /** Bytes a line may read. Default 5 MiB (decision 0816). */
  readonly maxSize?: number;
  /**
   * The page request's `ctx.signal`, read when a line runs: a line stops when the visitor leaves (decision 0825).
   * A function, so a page without `fetch` lines never makes the signal.
   */
  readonly signal?: () => AbortSignal;
}

interface Running extends FetchScope {
  readonly payload: Map<string, PayloadEntry>;
  /** Keys already written into the page, by its payload tag or an earlier chunk (decision 0776). */
  readonly written: Set<string>;
}

const scope = new AsyncLocalStorage<Running>();

/**
 * Runs `render` with fetches enabled for `fetchScope`, and returns its result with the payload collected meanwhile.
 *
 * @example
 * ```ts
 * const html = await withFetchScope({ request, dispatch: app.handle, origins: [], apiBase: undefined, clientOnly: false }, render);
 * ```
 */
export function withFetchScope<T>(fetchScope: FetchScope, render: () => Promise<T>): Promise<T> {
  return scope.run({ ...fetchScope, payload: new Map(), written: new Set() }, render);
}

/** Whether the page being rendered is rendered for the browser only. */
export function isClientOnly(): boolean {
  return scope.getStore()?.clientOnly === true;
}

/**
 * The tag with the page's payload and allowed origins, or `""` when there is nothing to write. Written at the end
 * of the body, so smooth navigation, which replaces the body, brings the next page's payload with it.
 *
 * @example
 * ```ts
 * html = html.replace("</body>", payloadTag() + "</body>");
 * ```
 */
export function payloadTag(): string {
  const running = scope.getStore();
  if (running === undefined || (running.payload.size === 0 && running.origins.length === 0)) return "";
  for (const key of running.payload.keys()) running.written.add(key);
  const json = safeJson({ origins: running.origins, data: Object.fromEntries(running.payload) });
  return `<script type="application/json" id="${PAYLOAD_ID}">${json}</script>`;
}

/** JSON that cannot end a script element or open a comment. */
function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/**
 * The payload entries added since the page's payload tag or the last call, as JSON, or `""` when there are none.
 * A streamed page's late content calls it once it is ready, so `fetch` lines inside it hydrate from the server like
 * those in the shell (decision 0776).
 *
 * @example
 * ```ts
 * registry.add(content, latePayload); // the chunk carries `{"app/pages/index#posts#/api/posts":{"data":[]}}`
 * ```
 */
export function latePayload(): string {
  const running = scope.getStore();
  if (running === undefined) return "";
  const data: Record<string, PayloadEntry> = {};
  let found = false;
  for (const [key, entry] of running.payload) {
    if (running.written.has(key)) continue;
    running.written.add(key);
    data[key] = entry;
    found = true;
  }
  return found ? safeJson(data) : "";
}

const IDLE = { data: null, pending: false, error: null };

function result<T>(state: { data: unknown; pending: boolean; error: FetchError | null }): FetchResult<T> {
  // The data is JSON from the response, typed by the line's annotation (`fetch posts: Post[] = ...`).
  return { ...state, data: state.data as T | null, refresh: () => Promise.resolve() };
}

/** Redirects a server-side `fetch` line follows, like a browser's limit but smaller: APIs rarely chain them. */
const MAX_REDIRECTS = 5;

/**
 * Fetches another origin, following redirects only to origins the line may reach. `redirect: "follow"` would let
 * a listed API, or an open redirect on it, send the server to any host, a cloud metadata address or `localhost`
 * included, and the answer would land in the page's payload (decision 0796). Credentials set by the line do not
 * follow a redirect to another origin, as in browsers.
 */
async function fetchListed(
  target: URL,
  headers: Headers,
  allowed: (origin: string) => boolean,
  signal: AbortSignal,
): Promise<Response> {
  let url = target;
  for (let hop = 0; ; hop += 1) {
    const response = await fetch(url, { headers, redirect: "manual", signal });
    const location = response.headers.get("location");
    if (response.status < 300 || response.status > 399 || location === null) return response;
    if (hop === MAX_REDIRECTS) throw new Error(`More than ${String(MAX_REDIRECTS)} redirects from ${target.href}.`);
    const next = new URL(location, url);
    if (!allowed(next.origin)) {
      throw new Error(`${url.origin} redirected to ${next.origin}, which is not in the fetch origins of the config.`);
    }
    if (next.origin !== url.origin) headers.delete("authorization");
    // The redirect's own body is not read; a failure to discard it changes nothing.
    await response.body?.cancel().catch(() => undefined);
    url = next;
  }
}

/** Thrown when an answer is over the size limit; its message goes into the line's `error`. */
class TooLarge extends Error {}

/**
 * Reads a JSON answer of at most `maxSize` bytes. The `Content-Length` is checked first, then the bytes as they
 * arrive, since a chunked answer has none: a huge answer is cancelled, never buffered whole (decision 0816).
 */
async function readJson(response: Response, maxSize: number, signal: AbortSignal): Promise<unknown> {
  const tooLarge = (): TooLarge => new TooLarge(`The answer is larger than ${formatSize(maxSize)} (fetch.maxSize).`);
  const length = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(length) && length > maxSize) {
    await response.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = response.body?.getReader();
  try {
    for (;;) {
      if (reader === undefined) break;
      const { done, value } = await within(signal, reader.read());
      if (done) break;
      total += value.byteLength;
      if (total > maxSize) throw tooLarge();
      chunks.push(value);
    }
  } catch (error) {
    // The rest of the body is not wanted; a failure to cancel it changes nothing.
    await reader?.cancel().catch(() => undefined);
    throw error;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** The line's own `timeout` in milliseconds, else the config's; `null` when the line's value is not a duration. */
function timeoutOf(running: Running, options: ReturnType<typeof fetchOptions>): number | null {
  const own = timeoutMs(options.timeout);
  return own === undefined ? (running.timeout ?? DEFAULT_FETCH_TIMEOUT * 1000) : own;
}

async function request(running: Running, url: string, options: ReturnType<typeof fetchOptions>): Promise<PayloadEntry> {
  const requested = new URL(running.request.url);
  // `site.url`'s origin when the config has one: the `Host` header is the client's to write (decision 0817).
  const own = running.origin ?? requested.origin;
  let target: URL;
  try {
    target = new URL(withBase(url, running.apiBase), new URL(requested.pathname + requested.search, own));
  } catch {
    return { error: { status: 0, message: `Not a URL: ${url}` } };
  }
  const base =
    typeof running.apiBase === "string" && running.apiBase !== "" ? new URL(running.apiBase, own).origin : own;
  const same = target.origin === own || (running.requestOrigin === true && target.origin === requested.origin);
  if (!same && target.origin !== base && !running.origins.includes(target.origin)) {
    return { error: { status: 0, message: `${target.origin} is not in the fetch origins of the config.` } };
  }
  const timeout = timeoutOf(running, options);
  if (timeout === null) {
    return { error: { status: 0, message: `${JSON.stringify(options.timeout)} is not a duration for \`timeout\`.` } };
  }
  const headers = new Headers(options.headers ?? {});
  headers.set("accept", "application/json");
  if (same) {
    headers.set("x-whippet-fetch", "1");
    // Cookies are the visitor's: forwarded to the app only when the line asks for them (decision 0503).
    const cookie = running.request.headers.get("cookie");
    if (options.credentials === "include" && cookie !== null) headers.set("cookie", cookie);
  }
  // One limit for the whole line: the answer, its redirects and its body (decision 0816). The request's signal stops
  // it too when the visitor leaves (decision 0825).
  const timer = AbortSignal.timeout(timeout);
  const signal = running.signal === undefined ? timer : AbortSignal.any([timer, running.signal()]);
  try {
    // The in-process dispatch gets its own client span and traceparent; other origins go through the traced
    // global fetch (decision 0723).
    const response = same
      ? await within(
          signal,
          traceOutgoing("GET", target, headers, () =>
            // The app's request enters its own data scope; the page keeps its own once it answered.
            keepDataScope(() => running.dispatch(new Request(target, { headers, signal }))),
          ),
        )
      : // The request's origin comes from its `Host` header, so a redirect may not reach it over the network.
        await fetchListed(
          target,
          headers,
          (origin) =>
            origin !== own && origin !== requested.origin && (origin === base || running.origins.includes(origin)),
          signal,
        );
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return {
        error: {
          status: response.status,
          message: `Request failed: ${String(response.status)} ${response.statusText}`.trim(),
        },
      };
    }
    return { data: pick(await readJson(response, running.maxSize ?? DEFAULT_FETCH_MAX_SIZE, signal), options.pick) };
  } catch (error) {
    if (signal.aborted && !timer.aborted) {
      // The visitor left: nobody reads this line's result, which says why it stopped.
      const reason: unknown = signal.reason;
      return { error: { status: 0, message: reason instanceof Error ? reason.message : String(reason) } };
    }
    if (timer.aborted && !(error instanceof TooLarge)) {
      const seconds = String(timeout / 1000);
      return { error: { status: 0, message: `No answer from ${target.origin} within ${seconds} s (fetch.timeout).` } };
    }
    return { error: { status: 0, message: error instanceof Error ? error.message : String(error) } };
  }
}

/**
 * Runs one `fetch` line for the first render. Compiled templates call it as `$w.fetchData`.
 *
 * @example
 * ```ts
 * const posts = await fetchData<Post[]>({ id: "app/pages/index", name: "posts", url: () => `/api/posts?page=${page}` });
 * ```
 */
export async function fetchData<T>(line: {
  readonly id: string;
  readonly name: string;
  readonly url: () => unknown;
  readonly options?: () => unknown;
}): Promise<FetchResult<T>> {
  const options = fetchOptions(line.options?.());
  const fallback = options.default ?? null;
  if (options.immediate === false) return result({ ...IDLE, data: fallback });
  const running = scope.getStore();
  const waiting = { data: fallback, pending: true, error: null };
  if (running === undefined || running.clientOnly || options.server === false || options.lazy === true) {
    return result(waiting);
  }
  const url = urlText(line.url());
  const key = payloadKey(line.id, line.name, url, options.key);
  const entry = running.payload.get(key) ?? (await request(running, url, options));
  running.payload.set(key, entry);
  return "data" in entry
    ? result({ data: entry.data, pending: false, error: null })
    : result({ data: fallback, pending: false, error: entry.error });
}
