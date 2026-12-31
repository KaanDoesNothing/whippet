/**
 * `fetch` lines in the browser (decisions 0500 and 0504). A component's client module imports this from
 * `whippet:fetch`, so it travels in the page's bundle and only pages with a fetch download it (decision 0505).
 *
 * Each line gets a reactive result in the root's client state: `{ data, pending, error, refresh() }`. Its URL and
 * options are compiled functions, run inside an effect, so when the client state they read changes the request
 * runs again: the previous one is aborted, and an answer that arrives after a newer request started is dropped.
 *
 * The first run hydrates: when the page's payload has the line's key, its data is used and nothing is fetched.
 */
import {
  PAYLOAD_ID,
  fetchOptions,
  payloadKey,
  pick,
  timeoutMs,
  urlText,
  withBase,
  type FetchError,
  type FetchOptions,
} from "./fetch-shared";

/** What the runtime lends the module for one client root (decision 0504). */
export interface FetchRoot {
  readonly root: Element;
  readonly state: Record<string, unknown>;
  /** Runs function `index` of the root's module. */
  run(index: number, el: Element): unknown;
  /** The runtime's own `effect` and `release`, so tracking uses the one signals instance of the page. */
  effect(fn: () => void): () => void;
  release(runner: () => void): void;
}

/** One `fetch` line in the compiled module: its name and the indexes of its URL and options functions. */
export interface FetchSpec {
  readonly name: string;
  readonly url: number;
  readonly options: number | null;
}

/** The result object the template reads. */
export interface FetchResult<T = unknown> {
  data: T | null;
  pending: boolean;
  error: FetchError | null;
  /** Loads the data again; resolves when it arrived or failed. */
  refresh(): Promise<void>;
}

interface Payload {
  readonly data: Readonly<Record<string, unknown>>;
  readonly origins: readonly string[];
}

/** The page's payload and allowed origins, read fresh: smooth navigation replaces the body that holds it. */
function readPayload(): Payload {
  try {
    const parsed: unknown = JSON.parse(document.getElementById(PAYLOAD_ID)?.textContent ?? "{}");
    if (typeof parsed !== "object" || parsed === null) return { data: {}, origins: [] };
    const data: unknown = Reflect.get(parsed, "data");
    const origins: unknown = Reflect.get(parsed, "origins");
    return {
      data: typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {},
      origins: Array.isArray(origins) ? origins.filter((origin): origin is string => typeof origin === "string") : [],
    };
  } catch {
    return { data: {}, origins: [] };
  }
}

function apiBase(): unknown {
  try {
    const config: unknown = JSON.parse(document.getElementById("whippet-config")?.textContent ?? "{}");
    return typeof config === "object" && config !== null ? Reflect.get(config, "apiBase") : undefined;
  } catch {
    return undefined;
  }
}

/** The request URL, or the reason it may not be fetched: only the page's origin, `apiBase`'s and listed ones. */
function target(url: string, origins: readonly string[]): URL | FetchError {
  const base = apiBase();
  let resolved: URL;
  try {
    resolved = new URL(withBase(url, base), location.href);
  } catch {
    return { status: 0, message: `Not a URL: ${url}` };
  }
  const allowed = [location.origin, ...origins];
  if (typeof base === "string" && base !== "") allowed.push(new URL(base, location.href).origin);
  if (!allowed.includes(resolved.origin)) {
    return { status: 0, message: `${resolved.origin} is not in the fetch origins of the config.` };
  }
  return resolved;
}

function isError(value: URL | FetchError): value is FetchError {
  return !(value instanceof URL);
}

function entryOf(value: unknown): { data: unknown } | { error: FetchError } | null {
  if (typeof value !== "object" || value === null) return null;
  if (Object.hasOwn(value, "data")) return { data: Reflect.get(value, "data") };
  const error: unknown = Reflect.get(value, "error");
  if (typeof error === "object" && error !== null) {
    return {
      error: { status: Number(Reflect.get(error, "status")) || 0, message: String(Reflect.get(error, "message")) },
    };
  }
  return null;
}

function start(r: FetchRoot, spec: FetchSpec, payload: Payload): () => void {
  const id = r.root.getAttribute("data-w-client") ?? "";
  let options: FetchOptions = {};
  let url = "";
  let controller: AbortController | null = null;
  let running: Promise<void> | null = null;
  let sequence = 0;
  let first = true;
  const initial = (): unknown => options.default ?? null;
  // Reading the result through the state proxy keeps every write reactive.
  const view = (): FetchResult => r.state[spec.name] as FetchResult;

  const load = (fromRefresh: boolean): Promise<void> => {
    if (fromRefresh && options.dedupe === "defer" && running !== null) return running;
    controller?.abort();
    const mine = ++sequence;
    const result = view();
    const resolved = target(url, payload.origins);
    if (isError(resolved)) {
      result.pending = false;
      result.error = resolved;
      result.data = initial();
      running = null;
      return Promise.resolve();
    }
    const abort = new AbortController();
    controller = abort;
    result.pending = true;
    const headers = { accept: "application/json", ...(options.headers ?? {}) };
    const request = async (): Promise<void> => {
      let next: { data: unknown } | { error: FetchError };
      try {
        // The line's own `timeout`, if any, bounds the request too; aborting by it is an error, not a newer request.
        const limit = timeoutMs(options.timeout);
        if (limit === null)
          throw new TypeError(`${JSON.stringify(options.timeout)} is not a duration for \`timeout\`.`);
        const response = await fetch(resolved, {
          headers,
          credentials: options.credentials ?? "same-origin",
          signal: limit === undefined ? abort.signal : AbortSignal.any([abort.signal, AbortSignal.timeout(limit)]),
        });
        if (!response.ok) {
          next = {
            error: {
              status: response.status,
              message: `Request failed: ${String(response.status)} ${response.statusText}`.trim(),
            },
          };
        } else {
          next = { data: pick(await response.json(), options.pick) };
        }
      } catch (error) {
        if (abort.signal.aborted) return;
        next = { error: { status: 0, message: error instanceof Error ? error.message : String(error) } };
      }
      // A newer request started meanwhile: its answer wins, whenever it arrives.
      if (mine !== sequence) return;
      result.pending = false;
      if ("data" in next) {
        result.data = next.data;
        result.error = null;
      } else {
        result.error = next.error;
        result.data = initial();
      }
    };
    const promise = request().finally(() => {
      if (running === promise) running = null;
    });
    running = promise;
    return promise;
  };

  r.state[spec.name] = { data: null, pending: false, error: null, refresh: () => load(true) };
  const runner = r.effect(() => {
    url = urlText(r.run(spec.url, r.root));
    options = fetchOptions(spec.options === null ? null : r.run(spec.options, r.root));
    const result = view();
    if (!first) {
      void load(false);
      return;
    }
    first = false;
    const hydrated = entryOf(payload.data[payloadKey(id, spec.name, url, options.key)]);
    if (hydrated !== null) {
      // The server fetched it while rendering this page: no second request (decision 0503).
      result.pending = false;
      if ("data" in hydrated) result.data = hydrated.data;
      else {
        result.error = hydrated.error;
        result.data = initial();
      }
      return;
    }
    result.data = initial();
    if (options.immediate === false) return;
    void load(false);
  });
  return () => {
    sequence += 1;
    controller?.abort();
    r.release(runner);
  };
}

/**
 * Starts the `fetch` lines of one client root and returns what stops them. Called from the compiled module's
 * `setup`, before the root's bindings first apply, so the template sees the hydrated data at once.
 *
 * @example
 * ```ts
 * export default { setup: (r) => fetches(r, [{ name: "posts", url: 0, options: null }]), fns: [...] };
 * ```
 */
export function fetches(r: FetchRoot, specs: readonly FetchSpec[]): () => void {
  const payload = readPayload();
  const stops = specs.map((spec) => start(r, spec, payload));
  return () => {
    for (const stop of stops) stop();
  };
}
