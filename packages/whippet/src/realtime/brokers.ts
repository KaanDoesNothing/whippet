/**
 * Brokers that carry `publish()` to every process (decisions 0706 and 0707): Redis pub/sub and Postgres
 * `LISTEN`/`NOTIFY`, both on Bun's built-in clients, so neither needs a package. Every process, the publisher
 * included, receives each message once, in the order the server saw them.
 */
import { SQL } from "bun";
import { logger } from "../log/index";
import { parseTraceparent } from "../telemetry/context";
import { isTopic, type PushBroker, type PushMessage } from "./hub";

/**
 * The publish/subscribe part of a Redis client: Bun's `RedisClient` has it, and so can a test double.
 *
 * @example
 * ```ts
 * const client: RedisPubSubLike = new Bun.RedisClient(Bun.env.REDIS_URL);
 * ```
 */
export interface RedisPubSubLike {
  publish(channel: string, message: string): Promise<unknown>;
  subscribe(channel: string, listener: (message: string, channel: string) => void): Promise<unknown>;
  unsubscribe(channel: string, listener: (message: string, channel: string) => void): Promise<unknown>;
  close?(): void;
}

/**
 * Options of {@link redisBroker}.
 *
 * @example
 * ```ts
 * const options: RedisBrokerOptions = { url: Bun.env.REDIS_URL, channel: "shop:push" };
 * ```
 */
export interface RedisBrokerOptions {
  /** Server address. Defaults to `REDIS_URL`, else Bun's default (`redis://localhost:6379`). */
  readonly url?: string;
  /** The channel every process publishes on. Defaults to `"whippet:push"`; apps sharing a server pick their own. */
  readonly channel?: string;
  /**
   * Clients to use instead of opening them: one publishes, the other subscribes (a Redis connection that
   * subscribes cannot send other commands). They are not closed when the app stops.
   */
  readonly clients?: { readonly publisher: RedisPubSubLike; readonly subscriber: RedisPubSubLike };
}

/** Turns a broker payload back into a message; anything else on a shared channel is dropped. */
function decode(text: string): PushMessage | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null) return null;
    const topic: unknown = Reflect.get(value, "topic");
    if (!isTopic(topic)) return null;
    const detail: unknown = Reflect.get(value, "detail");
    // The publisher's trace context (decision 0764), kept only when it is a valid `traceparent`.
    const trace: unknown = Reflect.get(value, "trace");
    return typeof trace === "string" && parseTraceparent(trace) !== null
      ? { topic, detail: detail ?? null, trace }
      : { topic, detail: detail ?? null };
  } catch {
    return null;
  }
}

const encode = (message: PushMessage): string =>
  JSON.stringify({ topic: message.topic, detail: message.detail, trace: message.trace });

/**
 * A broker over Redis pub/sub: one connection publishes, a second subscribes. Messages published while the
 * subscriber is reconnecting are lost; the push stream then refreshes everything when its browser reconnects
 * with an id this process does not know (decision 0423).
 *
 * @example
 * ```ts
 * import { redisBroker } from "whippet-lang/realtime";
 * defineConfig({ realtime: { broker: redisBroker({ url: Bun.env.REDIS_URL }) } });
 * ```
 */
export function redisBroker(options: RedisBrokerOptions = {}): PushBroker {
  const channel = options.channel ?? "whippet:push";
  const own = options.clients === undefined;
  const url = options.url ?? Bun.env.REDIS_URL;
  let publisher = options.clients?.publisher ?? null;
  let subscriber = options.clients?.subscriber ?? null;
  const open = (): RedisPubSubLike => new Bun.RedisClient(url);
  let subscribed: Promise<unknown> = Promise.resolve();
  return {
    async publish(message) {
      publisher ??= open();
      await publisher.publish(channel, encode(message));
    },
    subscribe(deliver) {
      subscriber ??= open();
      const listener = (text: string): void => {
        const message = decode(text);
        if (message !== null) deliver(message);
      };
      const client = subscriber;
      subscribed = client.subscribe(channel, listener);
      subscribed.catch((error: unknown) => {
        logger().error("the realtime broker could not subscribe", { channel, error });
      });
      return () => {
        void client.unsubscribe(channel, listener).catch(() => undefined);
      };
    },
    async ready() {
      await subscribed;
    },
    close() {
      if (!own) return;
      publisher?.close?.();
      subscriber?.close?.();
      publisher = null;
      subscriber = null;
    },
  };
}

/**
 * The part of a Postgres client the broker uses: `Bun.SQL` has it.
 *
 * @example
 * ```ts
 * const client: PostgresPubSubLike = new SQL(Bun.env.DATABASE_URL);
 * ```
 */
export interface PostgresPubSubLike {
  listen(channel: string, onnotify: (payload: string) => void): Promise<{ unlisten(): Promise<void> }>;
  notify(channel: string, payload?: string): Promise<void>;
  unsafe(query: string, values?: unknown[]): PromiseLike<unknown>;
  close?(): Promise<void>;
}

/**
 * Options of {@link postgresBroker}.
 *
 * @example
 * ```ts
 * const options: PostgresBrokerOptions = { url: Bun.env.DATABASE_URL };
 * ```
 */
export interface PostgresBrokerOptions {
  /** Server address. Defaults to `DATABASE_URL`. */
  readonly url?: string;
  /** The notification channel. Letters, digits and `_`. Defaults to `"whippet_push"`. */
  readonly channel?: string;
  /** A client to use instead of opening one; it is not closed when the app stops. */
  readonly sql?: PostgresPubSubLike;
}

/** Postgres refuses `NOTIFY` payloads of 8000 bytes or more; larger messages go through a table. */
export const NOTIFY_LIMIT = 7900;

/**
 * A broker over Postgres `LISTEN`/`NOTIFY`. A message too large for a notification (details may be 16 KiB) is
 * stored in the table `<channel>_messages` and its id is notified instead; rows older than a minute are deleted.
 * Messages are delivered in the order they were notified, also when some went through the table.
 *
 * @example
 * ```ts
 * import { postgresBroker } from "whippet-lang/realtime";
 * defineConfig({ realtime: { broker: postgresBroker({ url: Bun.env.DATABASE_URL }) } });
 * ```
 */
export function postgresBroker(options: PostgresBrokerOptions = {}): PushBroker {
  const channel = options.channel ?? "whippet_push";
  if (!/^[A-Za-z_]\w{0,40}$/.test(channel)) {
    throw new TypeError(
      `whippet: realtime.broker: the postgres channel ${JSON.stringify(channel)} must be letters, digits and "_".`,
    );
  }
  const url = options.url ?? Bun.env.DATABASE_URL;
  if (options.sql === undefined && (url === undefined || url === "")) {
    throw new TypeError('whippet: realtime.broker: "postgres" needs a url or DATABASE_URL. Set one of them.');
  }
  const own = options.sql === undefined;
  const sql: PostgresPubSubLike = options.sql ?? new SQL(url ?? "");
  const table = `${channel}_messages`;
  let created: Promise<unknown> | null = null;
  const createTable = (): Promise<unknown> =>
    (created ??= Promise.resolve(
      sql.unsafe(
        `CREATE TABLE IF NOT EXISTS ${table} (id BIGSERIAL PRIMARY KEY, message TEXT NOT NULL, ` +
          `created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
      ),
    ));
  let listening: Promise<{ unlisten(): Promise<void> }> | null = null;
  // Notifications are handled one after another, so a message read back from the table keeps its place.
  let queue: Promise<void> = Promise.resolve();
  const resolve = async (payload: string): Promise<PushMessage | null> => {
    const ref = /^\{"\$ref":(\d+)\}$/.exec(payload)?.[1];
    if (ref === undefined) return decode(payload);
    const rows: unknown = await sql.unsafe(`SELECT message FROM ${table} WHERE id = $1`, [ref]);
    // One row with the message column, as selected.
    const text = (rows as { message: string }[])[0]?.message;
    return text === undefined ? null : decode(text);
  };
  return {
    async publish(message) {
      const payload = encode(message);
      if (Buffer.byteLength(payload) < NOTIFY_LIMIT) {
        await sql.notify(channel, payload);
        return;
      }
      await createTable();
      await sql.unsafe(`DELETE FROM ${table} WHERE created_at < now() - interval '1 minute'`);
      const rows: unknown = await sql.unsafe(`INSERT INTO ${table} (message) VALUES ($1) RETURNING id`, [payload]);
      // One row with the new id, as returned.
      const id = String((rows as { id: string | number }[])[0]?.id ?? "");
      await sql.notify(channel, `{"$ref":${id}}`);
    },
    subscribe(deliver) {
      const onNotify = (payload: string): void => {
        queue = queue
          .then(() => resolve(payload))
          .then(
            (message) => {
              if (message !== null) deliver(message);
            },
            (error: unknown) => {
              logger().error("the realtime broker could not read a message", { channel, error });
            },
          );
      };
      listening = Promise.resolve(sql.listen(channel, onNotify));
      const current = listening;
      current.catch((error: unknown) => {
        logger().error("the realtime broker could not listen", { channel, error });
      });
      return () => {
        void current.then((subscription) => subscription.unlisten()).catch(() => undefined);
      };
    },
    async ready() {
      await listening;
    },
    async close() {
      if (own) await sql.close?.();
    },
  };
}
