/**
 * Overload protection (decision 0709): at most `http.maxConcurrent` requests are handled at once; up to
 * `http.queue` more wait their turn for at most `http.queueTimeout`, and the rest are answered at once with
 * `503 Service Unavailable` and `Retry-After`. Answering early keeps latency bounded for the requests that are
 * let in, instead of every request slowing down until the process runs out of memory.
 */
import { parseDuration, type DurationString } from "../session/duration";

/**
 * The overload options of `http`.
 *
 * @example
 * ```ts
 * const options: OverloadOptions = { maxConcurrent: 200, queue: 400, queueTimeout: "5s" };
 * ```
 */
export interface OverloadOptions {
  /** Requests handled at once. Off when absent: a useful number depends on the app and the machine. */
  readonly maxConcurrent?: number;
  /** Requests that may wait for a place. Defaults to `maxConcurrent`; `0` refuses at once. */
  readonly queue?: number;
  /** How long a request waits for a place before it gets `503`: seconds or `"5s"`. Defaults to 5 seconds. */
  readonly queueTimeout?: number | DurationString;
}

/**
 * The admission gate of a running app.
 *
 * @example
 * ```ts
 * const gate = overloadGate({ maxConcurrent: 100 }, "/_whippet");
 * ```
 */
export interface OverloadGate {
  /** Takes a place for `request`, waiting in the queue if needed; a `503` response when there is none. */
  enter(request: Request): Promise<Response | null>;
  /** Gives the place of `request` back; does nothing for a request that has none. */
  leave(request: Request): void;
  /** Whether requests are waiting: the process is at capacity. */
  overloaded(): boolean;
  /** Requests holding a place now. */
  readonly active: number;
}

/** A place held longer than this is given back, in case a response never reported its end. */
export const STALE_AFTER = 60_000;

function whole(value: unknown, option: string, min: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) {
    throw new TypeError(
      `whippet: http.${option}: ${String(value)} is not a whole number of at least ${String(min)}. ` +
        `Use a number such as 100.`,
    );
  }
  return value;
}

/**
 * Creates the gate, or `null` when `maxConcurrent` is not set. Requests to `<path>/health/...`, the push stream
 * (`<path>/events`, which has its own limit) and WebSocket upgrades are never limited.
 *
 * @example
 * ```ts
 * const gate = overloadGate({ maxConcurrent: 2, queue: 0 }, "/_whippet");
 * const refused = await gate?.enter(request); // null: a place was free
 * ```
 */
export function overloadGate(options: OverloadOptions | undefined, path: string): OverloadGate | null {
  if (options?.maxConcurrent === undefined) return null;
  const max = whole(options.maxConcurrent, "maxConcurrent", 1);
  const queueSize = options.queue === undefined ? max : whole(options.queue, "queue", 0);
  const timeout =
    options.queueTimeout === undefined ? 5000 : parseDuration(options.queueTimeout, "http.queueTimeout") * 1000;
  const retryAfter = String(Math.min(30, Math.max(1, Math.ceil(timeout / 1000))));
  const holding = new Map<Request, number>();
  const waiting: { readonly admit: () => void }[] = [];
  const exempt = (request: Request): boolean => {
    if (request.headers.get("upgrade")?.toLowerCase() === "websocket") return true;
    const pathname = new URL(request.url).pathname;
    return pathname.startsWith(`${path}/health`) || pathname === `${path}/events`;
  };
  const busy = (): Response =>
    new Response("The server is busy. Try again shortly.", {
      status: 503,
      headers: { "content-type": "text/plain; charset=utf-8", "retry-after": retryAfter, "cache-control": "no-store" },
    });
  const sweep = (): void => {
    const before = Date.now() - STALE_AFTER;
    for (const [request, since] of holding) if (since < before) holding.delete(request);
  };
  const next = (): void => {
    while (holding.size < max) {
      const first = waiting.shift();
      if (first === undefined) return;
      first.admit();
    }
  };
  return {
    get active() {
      return holding.size;
    },
    overloaded: () => waiting.length > 0 || holding.size >= max,
    async enter(request) {
      if (exempt(request)) return null;
      if (holding.size >= max) {
        sweep();
        next();
      }
      if (holding.size < max && waiting.length === 0) {
        holding.set(request, Date.now());
        return null;
      }
      if (waiting.length >= queueSize) return busy();
      const admitted = await new Promise<boolean>((done) => {
        const entry = {
          // The place is taken here, before the waiting request resumes, so `next` never admits too many.
          admit: () => {
            clearTimeout(timer);
            holding.set(request, Date.now());
            done(true);
          },
        };
        const timer = setTimeout(() => {
          const index = waiting.indexOf(entry);
          if (index >= 0) waiting.splice(index, 1);
          done(false);
        }, timeout);
        waiting.push(entry);
      });
      return admitted ? null : busy();
    },
    leave(request) {
      if (holding.delete(request)) next();
    },
  };
}
