/**
 * The push client (decision 0424): one stream per page for every live root with a `data-w-listen` token. It
 * posts the tokens to `{path}/events`, reads the Server-Sent Events answer, and fires {@link REFRESH} on the
 * roots each event names. It reconnects with exponential backoff and jitter, sending the last event id so the
 * server replays what was missed, and starts over with the new page's roots after a navigation (roots that
 * left are released with their page).
 */
import { NAVIGATED } from "../navigate/events";
import { PUSH, REFRESH } from "./events";
import { eventParser, type StreamEvent } from "./sse";

/** The first reconnect waits about this long; each failure doubles it, up to {@link MAX_DELAY_MS}. */
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;

/**
 * How long to wait before reconnect attempt `attempt` (0 first): doubling, capped, with jitter so the pages of a
 * restarted server do not all come back at once.
 *
 * @example
 * ```ts
 * backoff(0, () => 1); // 1000
 * backoff(10, () => 1); // 30000
 * ```
 */
export function backoff(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt);
  return Math.round(ceiling * (0.5 + random() / 2));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const indexes = (value: unknown): number[] =>
  Array.isArray(value) ? value.filter((item): item is number => Number.isInteger(item)) : [];

/**
 * Acts on one event: refreshes the roots it names (once each) and fires {@link PUSH} with every detail.
 *
 * @example
 * ```ts
 * handleEvent({ id: "a-1", type: "refresh", data: '{"r":[0],"e":[]}' }, roots);
 * ```
 */
export function handleEvent(event: StreamEvent, roots: readonly Element[]): void {
  if (event.type !== "refresh") return;
  let data: unknown;
  try {
    data = JSON.parse(event.data);
  } catch {
    return;
  }
  if (!isRecord(data)) return;
  for (const index of new Set(indexes(data.r))) {
    const root = roots[index];
    // The event id goes back with the refresh, so the server can link it to the publish (decision 0764).
    if (root?.isConnected === true) root.dispatchEvent(new CustomEvent(REFRESH, { detail: event.id }));
  }
  for (const item of Array.isArray(data.e) ? data.e : []) {
    if (!isRecord(item) || typeof item.topic !== "string") continue;
    for (const index of new Set(indexes(item.r))) {
      roots[index]?.dispatchEvent(
        new CustomEvent(PUSH, { detail: { topic: item.topic, detail: item.detail ?? null }, bubbles: true }),
      );
    }
  }
}

/**
 * Starts the push client for the endpoint at `path` (the plugin's `path`).
 *
 * @example
 * ```ts
 * startPush("/_whippet");
 * ```
 */
export function startPush(path: string): void {
  let roots: Element[] = [];
  let controller: AbortController | null = null;
  let last: string | null = null;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** A reconnect is scheduled. */
  let waiting = false;

  const scan = (): Element[] => [...document.querySelectorAll("[data-whippet][data-w-listen]")];

  const retry = (): void => {
    clearTimeout(timer);
    waiting = true;
    timer = setTimeout(() => void connect(), backoff(attempt));
    attempt += 1;
  };

  const connect = async (): Promise<void> => {
    clearTimeout(timer);
    waiting = false;
    controller?.abort();
    roots = scan();
    if (roots.length === 0) {
      controller = null;
      return;
    }
    const mine = new AbortController();
    controller = mine;
    const tokens = roots.map((root) => root.getAttribute("data-w-listen") ?? "");
    let response: Response;
    try {
      response = await fetch(`${path}/events`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify(last === null ? { tokens } : { tokens, last }),
        credentials: "same-origin",
        redirect: "error",
        signal: mine.signal,
      });
    } catch {
      if (!mine.signal.aborted) retry();
      return;
    }
    // Another build, an expired page or another session: as for actions, a fresh page is the way back (0190).
    if (response.status === 409 || response.status === 403) {
      window.location.reload();
      return;
    }
    if (!response.ok || response.body === null) {
      if (response.status >= 500 || response.status === 429) retry();
      else console.error(`[whippet] the push stream was refused (${String(response.status)}).`);
      return;
    }
    const feed = eventParser((event) => {
      if (event.id !== null) last = event.id;
      if (event.type === "open") attempt = 0;
      handleEvent(event, roots);
    });
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        feed(value);
      }
    } catch {
      // Cut by the network, the server, or our own abort.
    }
    // The server ends the stream when a token expires or it restarts: come back with the renewed tokens.
    if (!mine.signal.aborted) retry();
  };

  document.addEventListener(NAVIGATED, () => {
    const next = scan();
    if (next.length === roots.length && next.every((root, index) => root === roots[index])) return;
    // The new page's components were rendered just now; their tokens say where to start.
    last = null;
    attempt = 0;
    void connect();
  });
  window.addEventListener("online", () => {
    if (waiting) void connect();
  });
  void connect();
}
