/**
 * The plugin's `realtime` option (decisions 0423 and 0425): limits of the push stream and the broker that
 * carries `publish()` between processes. Push itself needs no option: a component with a `listen` line turns it
 * on for its pages.
 */
import { parseSize, type SizeString } from "../server/size";
import { setBroker, type PushBroker } from "./hub";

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
  /** Carries `publish()` to every process. Defaults to this process only (decision 0425). */
  readonly broker?: PushBroker;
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
  if (options.broker !== undefined) setBroker(options.broker);
  return {
    maxConnections,
    maxMessage: parseSize(options.maxMessage ?? "64kb", "realtime.maxMessage"),
    open: 0,
  };
}
