/**
 * The process's publish/subscribe hub (decision 0421). `publish(topic, detail)` hands a message to the broker;
 * the broker delivers it to every process's hub, which tells the subscribers of that topic in this process: open
 * push streams of live components and WebSocket routes that subscribed.
 *
 * The default broker is in-process: it delivers to this process only. Several processes need a shared broker
 * (decision 0425), which plugs in with {@link setBroker}. The hub keeps the last messages so a stream that
 * reconnects with `Last-Event-ID` gets what it missed (decision 0423).
 *
 * The hub lives on `globalThis` under a registry symbol, so two copies of this module (the plugin's and the
 * app's `whippet-lang/realtime`) share it.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { assertJson } from "../live/json";
import { logger } from "../log/index";
import { formatTraceparent, parseTraceparent, type SpanContext } from "../telemetry/context";
import { activeSpan } from "../telemetry/tracer";

/**
 * One published message, as brokers carry it between processes.
 *
 * @example
 * ```ts
 * const message: PushMessage = { topic: "orders", detail: { id: 7 } };
 * ```
 */
export interface PushMessage {
  readonly topic: string;
  /** JSON data for the browser, or `null`. */
  readonly detail: unknown;
  /**
   * The `traceparent` of the span that published, when it was traced, so the refreshes it causes link to it
   * (decision 0764). Stays on the server: the stream sends only the event id.
   */
  readonly trace?: string;
}

/**
 * Carries messages between processes. `publish` sends one to every process, this one included; `subscribe`
 * receives the messages of every process and returns a function that stops receiving.
 *
 * @example
 * ```ts
 * const broker: PushBroker = {
 *   publish: (message) => redis.publish("whippet", JSON.stringify(message)),
 *   subscribe: (deliver) => listenToRedis("whippet", (text) => deliver(JSON.parse(text))),
 * };
 * ```
 */
export interface PushBroker {
  publish(message: PushMessage): void | Promise<void>;
  subscribe(deliver: (message: PushMessage) => void): () => void;
  /** Resolves once the subscription is in place, so messages published after it arrive. Optional. */
  ready?(): Promise<void>;
  /** Closes the broker's connections when the app stops. Optional. */
  close?(): void | Promise<void>;
}

/** One delivered message with its place in this process's sequence. */
export interface Delivered extends PushMessage {
  readonly seq: number;
}

type Listener = (message: Delivered) => void;

/**
 * One process's hub: its subscribers, recent messages and broker. A process has one (see {@link withHub}).
 *
 * @example
 * ```ts
 * const hub: Hub = createHub(memoryBroker());
 * ```
 */
export interface Hub {
  /** Random per process, so an event id from another process or an earlier run is never mistaken for ours. */
  readonly epoch: string;
  seq: number;
  readonly listeners: Map<string, Set<Listener>>;
  /** The last messages, oldest first, for streams that reconnect. */
  readonly recent: Delivered[];
  broker: PushBroker;
  stop: () => void;
}

/** How many messages the hub keeps for reconnecting streams. */
export const RECENT_LIMIT = 512;
/** The longest topic, in characters. */
export const MAX_TOPIC = 200;
/** The largest detail, as JSON, in bytes: it goes to every subscribed browser. */
export const MAX_DETAIL = 16 * 1024;

const TOPIC = /^[^\s\p{Cc}]+$/u;

/**
 * Whether `value` is a valid topic: a string of 1 to 200 characters without spaces or control characters.
 *
 * @example
 * ```ts
 * isTopic("orders:42"); // true
 * isTopic("two words"); // false
 * ```
 */
export function isTopic(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_TOPIC && TOPIC.test(value);
}

/**
 * A broker that delivers in this process only: the default (decision 0425).
 *
 * @example
 * ```ts
 * setBroker(memoryBroker());
 * ```
 */
export function memoryBroker(): PushBroker {
  const receivers = new Set<(message: PushMessage) => void>();
  return {
    publish(message) {
      for (const deliver of receivers) deliver(message);
    },
    subscribe(deliver) {
      receivers.add(deliver);
      return () => receivers.delete(deliver);
    },
  };
}

const HUB = Symbol.for("whippet.realtime.hub");

function deliverLocally(hub: Hub, message: PushMessage): void {
  if (!isTopic(message.topic)) return; // A broker shared with other software may carry anything.
  hub.seq += 1;
  const delivered: Delivered = {
    topic: message.topic,
    detail: message.detail ?? null,
    seq: hub.seq,
    ...(message.trace === undefined ? {} : { trace: message.trace }),
  };
  hub.recent.push(delivered);
  if (hub.recent.length > RECENT_LIMIT) hub.recent.shift();
  for (const listener of hub.listeners.get(message.topic) ?? []) {
    try {
      listener(delivered);
    } catch (error) {
      logger().error("a subscriber failed", { topic: message.topic, error });
    }
  }
}

/**
 * Creates a hub on `broker`. The process's own hub is made on first use; tests make more to stand for other
 * processes and run code against one with {@link withHub}.
 *
 * @example
 * ```ts
 * const other = createHub(network.broker());
 * ```
 */
export function createHub(broker: PushBroker = memoryBroker()): Hub {
  const created: Hub = {
    epoch: Buffer.from(crypto.getRandomValues(new Uint8Array(6))).toString("base64url"),
    seq: 0,
    listeners: new Map(),
    recent: [],
    broker,
    stop: () => undefined,
  };
  created.stop = broker.subscribe((message) => {
    deliverLocally(created, message);
  });
  return created;
}

const scoped = new AsyncLocalStorage<Hub>();

/**
 * Runs `fn` with `hub` as the process's hub, for tests that play several processes in one (decision 0706).
 *
 * @example
 * ```ts
 * await withHub(other, () => app.handle(request));
 * ```
 */
export function withHub<T>(hub: Hub, fn: () => T): T {
  return scoped.run(hub, fn);
}

function hub(): Hub {
  const inScope = scoped.getStore();
  if (inScope !== undefined) return inScope;
  const known: unknown = Reflect.get(globalThis, HUB);
  // Only this function stores a value under the symbol.
  if (typeof known === "object" && known !== null) return known as Hub;
  const created = createHub();
  Reflect.set(globalThis, HUB, created);
  return created;
}

/**
 * The broker of the current hub.
 *
 * @example
 * ```ts
 * await currentBroker().ready?.();
 * ```
 */
export function currentBroker(): PushBroker {
  return hub().broker;
}

/**
 * Replaces the broker, for example with one backed by Redis so every process hears every message (decision
 * 0425). Call it once at startup, before anything publishes.
 *
 * @example
 * ```ts
 * import { setBroker } from "whippet-lang/realtime";
 * setBroker(redisBroker(Bun.env.REDIS_URL));
 * ```
 */
export function setBroker(broker: PushBroker): void {
  const current = hub();
  current.stop();
  current.broker = broker;
  current.stop = broker.subscribe((message) => {
    deliverLocally(current, message);
  });
}

/**
 * Tells every live component that listens to `topic` (on every open page, for every visitor allowed to see it)
 * to load and render again, and sends `detail` to WebSocket routes that subscribed. Call it from anywhere on the
 * server: an action, a server route, a scheduled task. `detail` reaches the browser: keep it small and free of
 * anything a subscriber may not see.
 *
 * Throws for a topic that is not 1 to 200 characters without spaces, and for a detail that is not JSON or larger
 * than 16 KiB.
 *
 * @example
 * ```ts
 * import { publish } from "whippet-lang/realtime";
 * await saveOrder(order);
 * publish(`orders:${order.customerId}`, { id: order.id });
 * ```
 */
export function publish(topic: string, detail: unknown = null): Promise<void> {
  if (!isTopic(topic)) {
    throw new TypeError(
      `publish(${JSON.stringify(topic)}): a topic is 1 to ${String(MAX_TOPIC)} characters without spaces, such as "orders:42".`,
    );
  }
  assertJson(detail, `publish(${JSON.stringify(topic)}) detail`);
  const size = Buffer.byteLength(JSON.stringify(detail));
  if (size > MAX_DETAIL) {
    throw new TypeError(
      `publish(${JSON.stringify(topic)}): the detail is ${String(size)} bytes; keep it under ${String(MAX_DETAIL)} ` +
        `and let the component load the rest.`,
    );
  }
  // The publishing span, sampled only: a link to a span that is never exported would lead nowhere.
  const context = activeSpan()?.context;
  const trace = context?.sampled === true ? formatTraceparent(context) : undefined;
  return Promise.resolve(hub().broker.publish(trace === undefined ? { topic, detail } : { topic, detail, trace }));
}

/**
 * The span that published the message with event id `id` in this process (decision 0764), for the refresh it
 * caused to link to. `null` for an id of another process or run, a message no longer kept, or an untraced one.
 *
 * @example
 * ```ts
 * const link = publishedBy("Xq0v3sKa-18");
 * ```
 */
export function publishedBy(id: string): SpanContext | null {
  const current = hub();
  const dash = id.lastIndexOf("-");
  if (dash < 0 || id.slice(0, dash) !== current.epoch) return null;
  const seq = Number(id.slice(dash + 1));
  const found = current.recent.find((message) => message.seq === seq);
  const parsed = parseTraceparent(found?.trace);
  return parsed === null ? null : { ...parsed, traceState: null };
}

/**
 * Calls `listener` for every message on one of `topics` in this process. Returns a function that stops it.
 *
 * @example
 * ```ts
 * const stop = subscribeTopics(["orders"], (message) => send(message));
 * ```
 */
export function subscribeTopics(topics: Iterable<string>, listener: Listener): () => void {
  const { listeners } = hub();
  const list = [...new Set(topics)];
  for (const topic of list) {
    let set = listeners.get(topic);
    if (set === undefined) listeners.set(topic, (set = new Set()));
    set.add(listener);
  }
  return () => {
    for (const topic of list) {
      const set = listeners.get(topic);
      set?.delete(listener);
      if (set?.size === 0) listeners.delete(topic);
    }
  };
}

/**
 * The id of the last message delivered in this process, as a stream's `id:` line writes it.
 *
 * @example
 * ```ts
 * lastEventId(); // "Xq0v3sKa-17"
 * ```
 */
export function lastEventId(): string {
  const current = hub();
  return `${current.epoch}-${String(current.seq)}`;
}

/**
 * The event id of a delivered message.
 *
 * @example
 * ```ts
 * eventId(message); // "Xq0v3sKa-18"
 * ```
 */
export function eventId(message: Delivered): string {
  return `${hub().epoch}-${String(message.seq)}`;
}

/**
 * What a stream missed since `id`: the later messages on `topics`, or `"unknown"` when the id is from another
 * process or older than the messages the hub keeps, so the caller must assume it missed anything.
 *
 * @example
 * ```ts
 * const missed = missedSince(request.headers.get("last-event-id"), topics);
 * ```
 */
export function missedSince(id: string, topics: ReadonlySet<string>): Delivered[] | "unknown" {
  const current = hub();
  const dash = id.lastIndexOf("-");
  const seq = Number(id.slice(dash + 1));
  if (id.slice(0, dash) !== current.epoch || !Number.isSafeInteger(seq) || seq < 0 || seq > current.seq) {
    return "unknown";
  }
  const oldest = current.recent[0]?.seq ?? current.seq + 1;
  if (seq < oldest - 1) return "unknown";
  return current.recent.filter((message) => message.seq > seq && topics.has(message.topic));
}

/**
 * The oldest of the event ids the tokens were rendered at, or `null` when none has one. Ids of another process
 * sort first, so a stream reaching another process refreshes everything.
 *
 * @example
 * ```ts
 * oldestId([{ l: "Xq0v3sKa-17" }, { l: "Xq0v3sKa-12" }]); // "Xq0v3sKa-12"
 * ```
 */
export function oldestId(tokens: readonly { readonly l?: string }[]): string | null {
  const { epoch } = hub();
  let oldest: string | null = null;
  let oldestSeq = Infinity;
  for (const { l } of tokens) {
    if (l === undefined) continue;
    const dash = l.lastIndexOf("-");
    const seq = l.slice(0, dash) === epoch ? Number(l.slice(dash + 1)) : -1;
    if (seq < oldestSeq) {
      oldestSeq = seq;
      oldest = l;
    }
  }
  return oldest;
}
