/**
 * The plugin's `realtime` option (decisions 0423 and 0425): limits of the push stream and the broker that
 * carries `publish()` between processes. Push itself needs no option: a component with a `listen` line turns it
 * on for its pages.
 */
import { parseSize, type SizeString } from "../server/size";
import { logger } from "../log/index";
import { postgresBroker, redisBroker } from "./brokers";
import { setBroker, type PushBroker } from "./hub";

/**
 * The `realtime.broker` option (decision 0706): `"redis"` (`REDIS_URL`), `"postgres"` (`DATABASE_URL`), an
 * address whose scheme picks one of them, or a broker object.
 *
 * @example
 * ```ts
 * const broker: BrokerOption = { url: "redis://cache:6379", channel: "shop:push" };
 * ```
 */
export type BrokerOption =
  "memory" | "redis" | "postgres" | { readonly url: string; readonly channel?: string } | PushBroker;

/**
 * The `realtime` option. `false` turns the push stream off (components with `listen` then render, but never
 * refresh by themselves).
 *
 * @example
 * ```ts
 * defineConfig({ realtime: { maxConnections: 5000, broker: redisBroker(Bun.env.REDIS_URL) } });
 * ```
 */
export interface RealtimeOptions {
  /** Open push streams this process accepts at once; more get `503`. Defaults to 10 000. */
  readonly maxConnections?: number;
  /**
   * Carries `publish()` and live-query changes to every process (decisions 0425 and 0706): `"redis"`, `"postgres"`,
   * `{ url, channel? }` or a broker object. Defaults to this process only.
   */
  readonly broker?: BrokerOption;
  /** Largest WebSocket message a `defineSocket` route accepts unless it sets its own. Defaults to `"64kb"`. */
  readonly maxMessage?: number | SizeString;
}

/**
 * The resolved `realtime` option.
 *
 * @example
 * ```ts
 * const config: RealtimeConfig = realtimeConfig({});
 * ```
 */
export interface RealtimeConfig {
  readonly maxConnections: number;
  readonly maxMessage: number;
  /** Streams open now, counted by the stream handler. */
  open: number;
  /** Closes the broker this option opened, when the app stops. */
  close(): Promise<void>;
}

function fail(problem: string): never {
  throw new TypeError(`whippet: realtime.broker: ${problem}`);
}

/**
 * The broker an option names, and whether the app opened it (and so closes it). `null` keeps the current one.
 *
 * @example
 * ```ts
 * brokerFrom("redis"); // { broker: redisBroker(), owned: true }
 * ```
 */
export function brokerFrom(option: unknown): { readonly broker: PushBroker; readonly owned: boolean } | null {
  if (option === undefined || option === "memory") return null;
  if (option === "redis") return { broker: redisBroker(), owned: true };
  if (option === "postgres") return { broker: postgresBroker(), owned: true };
  if (typeof option !== "object" || option === null) {
    return fail(`${JSON.stringify(option)} is not a broker. Use "redis", "postgres", { url } or a broker object.`);
  }
  if (typeof Reflect.get(option, "publish") === "function" && typeof Reflect.get(option, "subscribe") === "function") {
    // Checked to have the two methods a broker needs.
    return { broker: option as PushBroker, owned: false };
  }
  const url: unknown = Reflect.get(option, "url");
  const channel: unknown = Reflect.get(option, "channel");
  if (typeof url !== "string") return fail('`url` must be a string such as "redis://cache:6379".');
  if (channel !== undefined && typeof channel !== "string") return fail("`channel` must be a string.");
  const named = channel === undefined ? {} : { channel };
  if (/^rediss?:/i.test(url)) return { broker: redisBroker({ url, ...named }), owned: true };
  if (/^postgres(ql)?:/i.test(url)) return { broker: postgresBroker({ url, ...named }), owned: true };
  return fail(`${JSON.stringify(url.split(":")[0])} addresses are not supported. Use redis:// or postgres://.`);
}

const DEFAULT_MAX_CONNECTIONS = 10_000;

/**
 * Checks and resolves the option, and installs its broker. Throws at startup for bad values.
 *
 * @example
 * ```ts
 * realtimeConfig({ maxConnections: 100 }).maxConnections; // 100
 * ```
 */
export function realtimeConfig(options: RealtimeOptions): RealtimeConfig {
  const maxConnections = options.maxConnections ?? DEFAULT_MAX_CONNECTIONS;
  if (!Number.isSafeInteger(maxConnections) || maxConnections < 1) {
    throw new Error(
      `whippet: realtime.maxConnections: ${String(maxConnections)} is not a positive whole number. Use a number such as 10000.`,
    );
  }
  const chosen = brokerFrom(options.broker);
  if (chosen !== null) setBroker(chosen.broker);
  // Several workers of `whippet start` (decision 0700) without a shared broker reach only their own visitors.
  const workers = Number(Bun.env.WHIPPET_WORKERS ?? "1");
  if (chosen === null && workers > 1 && Bun.env.WHIPPET_WORKER_ID === "0") {
    logger().warn(
      'publish() reaches only the visitors of the worker that calls it. Set realtime: { broker: "redis" } ' +
        'or "postgres" to reach every worker.',
    );
  }
  return {
    maxConnections,
    maxMessage: parseSize(options.maxMessage ?? "64kb", "realtime.maxMessage"),
    open: 0,
    async close() {
      if (chosen?.owned === true) await chosen.broker.close?.();
    },
  };
}
