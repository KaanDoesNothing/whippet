/**
 * The push stream (decision 0423): `POST {path}/events` with the page's listen tokens answers with a
 * Server-Sent Events stream. One stream per page carries every listening component. When the server publishes
 * one of their topics, the stream names the components (by their place in the request) that must refresh;
 * each refresh then goes through the action endpoint, which checks the snapshot, identity and guard again.
 *
 * Checked in the action endpoint's order: origin, body size, JSON, signatures, expiry and build id, identity.
 * Bursts are coalesced: at most one event per {@link COALESCE_MS} per stream.
 */
import { readBody } from "../live/body";
import type { LiveConfig } from "../live/config";
import { nowSeconds } from "../live/snapshot";
import type { ResolvedContext } from "../session/types";
import type { RealtimeConfig } from "./config";
import { eventId, lastEventId, missedSince, oldestId, subscribeTopics, type Delivered } from "./hub";
import { decodeListenToken, type ListenToken } from "./token";

/** The most listening components one page may stream for. */
export const MAX_STREAM_TOKENS = 32;
/** The largest request body: 32 tokens of a few hundred bytes each fit easily. */
const MAX_BODY = 64 * 1024;
/** The shortest time between two events of one stream, in milliseconds. */
export const COALESCE_MS = 100;
/** A comment line this often keeps proxies from closing an idle stream. */
export const HEARTBEAT_MS = 25_000;
/** The most event details one coalesced event carries; older ones are dropped, the refresh still happens. */
const MAX_DETAILS = 32;
/** The browser waits this long before reconnecting after the stream ends (the SSE `retry` field). */
const RETRY_MS = 2000;

const GENERIC: Readonly<Record<number, string>> = {
  400: "Bad request.",
  403: "Forbidden.",
  413: "The request is too large.",
  503: "Too many open streams.",
};

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

function refuse(config: LiveConfig, status: number, detail: string): Response {
  if (!config.production) return json({ error: detail }, status);
  const id = crypto.randomUUID();
  config.log(new Error(`whippet push stream refused (${status.toString()}): ${detail}`), id);
  return json({ error: GENERIC[status] ?? "Bad request.", id }, status);
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * What the stream handler needs besides the request.
 *
 * @example
 * ```ts
 * const options: StreamOptions = { live, realtime, crossSite, keepOpen: (request) => server?.timeout(request, 0) };
 * ```
 */
export interface StreamOptions {
  readonly live: LiveConfig;
  readonly realtime: RealtimeConfig;
  /** The plugin's origin check; it always applies here, as for actions. */
  readonly crossSite: (request: Request) => Response | undefined;
  /** Lifts the server's idle timeout for this request (Bun closes idle connections after 10 seconds). */
  readonly keepOpen?: (request: Request) => void;
}

type Checked = { readonly ok: true; readonly tokens: ListenToken[]; readonly last: string | null } | Response;

async function check(request: Request, ctx: ResolvedContext, options: StreamOptions): Promise<Checked> {
  const { live } = options;
  if (options.crossSite(request) !== undefined) return refuse(live, 403, "Cross-site request refused.");
  const body = await readBody(request, MAX_BODY);
  if (!body.ok) {
    return body.reason === "too large"
      ? refuse(live, 413, `The request body is larger than ${MAX_BODY.toString()} bytes.`)
      : refuse(live, 400, "The request body is not UTF-8.");
  }
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return refuse(live, 400, "Send the listen tokens as application/json.");
  }
  const message = parse(body.text);
  const list: unknown = typeof message === "object" && message !== null ? Reflect.get(message, "tokens") : undefined;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_STREAM_TOKENS) {
    return refuse(live, 400, `Send 1 to ${String(MAX_STREAM_TOKENS)} listen tokens in "tokens".`);
  }
  const keys = await live.keys;
  const tokens: ListenToken[] = [];
  for (const text of list) {
    const token = await decodeListenToken(keys, text);
    if (token === null) return refuse(live, 400, "Invalid listen token signature.");
    tokens.push(token);
  }
  // Another build or an expired token: the page must reload, as for an action (decision 0181).
  const now = nowSeconds();
  if (tokens.some((token) => token.x <= now || token.b !== live.buildId)) return json({ reload: true }, 409);
  const identity = live.identity(ctx);
  if (tokens.some((token) => token.u !== identity)) {
    return refuse(live, 403, "A listen token belongs to another user or session.");
  }
  const given: unknown = typeof message === "object" && message !== null ? Reflect.get(message, "last") : null;
  // Without an id of its own, the stream starts where the oldest component was rendered (decision 0423).
  const last = typeof given === "string" ? given : (request.headers.get("last-event-id") ?? oldestId(tokens));
  return { ok: true, tokens, last };
}

/**
 * Answers `POST {path}/events`: checks the listen tokens and streams refresh events until the browser leaves or
 * the first token expires (the browser then reconnects with the renewed tokens its components carry).
 *
 * @example
 * ```ts
 * app.post(`${path}/events`, ({ request, whippet, server }) => handleEvents(request, whippet, options), { parse: "none" });
 * ```
 */
export async function handleEvents(request: Request, ctx: ResolvedContext, options: StreamOptions): Promise<Response> {
  const checked = await check(request, ctx, options);
  if (checked instanceof Response) return checked;
  const { realtime } = options;
  if (realtime.open >= realtime.maxConnections) {
    return refuse(options.live, 503, "Too many open push streams.");
  }
  options.keepOpen?.(request);
  return new Response(openStream(request, checked.tokens, checked.last, realtime), {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      // Tells nginx not to buffer the stream.
      "x-accel-buffering": "no",
    },
  });
}

function openStream(
  request: Request,
  tokens: readonly ListenToken[],
  last: string | null,
  realtime: RealtimeConfig,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const topics = new Set(tokens.flatMap((token) => token.k));
  const pending = new Set<number>();
  const details: { topic: string; detail: unknown; r: number[] }[] = [];
  let lastId = "";
  let lastSent = 0;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let stop = (): void => undefined;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      realtime.open += 1;
      let closed = false;
      const write = (text: string): void => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          stop(); // The browser went away before `cancel` ran.
        }
      };
      const flush = (): void => {
        flushTimer = undefined;
        if (pending.size === 0) return;
        lastSent = Date.now();
        const data = JSON.stringify({ r: [...pending].sort((a, b) => a - b), e: details.splice(0) });
        pending.clear();
        write(`id: ${lastId}\nevent: refresh\ndata: ${data}\n\n`);
      };
      const schedule = (): void => {
        if (flushTimer !== undefined) return;
        flushTimer = setTimeout(flush, Math.max(0, lastSent + COALESCE_MS - Date.now()));
      };
      const take = (message: Delivered): void => {
        const indices: number[] = [];
        tokens.forEach((token, index) => {
          if (token.k.includes(message.topic)) indices.push(index);
        });
        for (const index of indices) pending.add(index);
        if (message.detail !== null) {
          details.push({ topic: message.topic, detail: message.detail, r: indices });
          if (details.length > MAX_DETAILS) details.shift();
        }
        lastId = eventId(message);
        schedule();
      };
      const unsubscribe = subscribeTopics(topics, take);
      lastId = lastEventId();
      write(`retry: ${String(RETRY_MS)}\nid: ${lastId}\nevent: open\ndata: {}\n\n`);
      if (last !== null && last !== "") {
        const missed = missedSince(last, topics);
        if (missed === "unknown") {
          // Another process or too long ago: refresh everything rather than miss a change.
          tokens.forEach((_token, index) => pending.add(index));
          schedule();
        } else {
          for (const message of missed) take(message);
          lastId = lastEventId();
        }
      }
      const heartbeat = setInterval(() => {
        write(": ping\n\n");
      }, HEARTBEAT_MS);
      const firstExpiry = Math.min(...tokens.map((token) => token.x));
      const expiry = setTimeout(
        () => {
          stop();
        },
        Math.min(2 ** 31 - 1, Math.max(0, firstExpiry * 1000 - Date.now())),
      );
      stop = () => {
        if (closed) return;
        closed = true;
        realtime.open -= 1;
        unsubscribe();
        clearInterval(heartbeat);
        clearTimeout(expiry);
        if (flushTimer !== undefined) clearTimeout(flushTimer);
        request.signal.removeEventListener("abort", stop);
        try {
          controller.close();
        } catch {
          // Already closed by the browser.
        }
      };
      request.signal.addEventListener("abort", stop);
    },
    cancel() {
      stop();
    },
  });
}
