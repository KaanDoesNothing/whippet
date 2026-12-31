/**
 * Postgres connection pools (decision 0752): `defineData({ pool })` in Whippet's words, turned into the options of
 * `new SQL(...)`. Every process has its own pool per database, so the default size shrinks as workers (0700) grow.
 */
import { availableParallelism } from "node:os";
import { parseDuration, type DurationString } from "../session/duration";

/**
 * The pool of each Postgres database of a data object: the primary, and each replica.
 *
 * @example
 * ```ts
 * const pool: PoolOptions = { max: 8, idleTimeout: "1m", maxAge: "30m", timeout: "10s" };
 * ```
 */
export interface PoolOptions {
  /** Most connections this process opens to one database. Default: 10, less with many workers (see the guide). */
  readonly max?: number;
  /** Closes a connection that had nothing to do for this long; `false` keeps it. Default `"1m"`. */
  readonly idleTimeout?: number | DurationString | false;
  /** Replaces a connection this long after it opened, once it is idle; `false` keeps it. Default `"30m"`. */
  readonly maxAge?: number | DurationString | false;
  /** How long one attempt to open a connection may take. Default `"10s"`. */
  readonly timeout?: number | DurationString;
}

/**
 * The pool settings `Bun.SQL` takes, in seconds; `0` turns a timer off.
 *
 * @example
 * ```ts
 * const settings: PoolSettings = { max: 10, idleTimeout: 60, maxLifetime: 1800, connectionTimeout: 10 };
 * ```
 */
export interface PoolSettings {
  readonly max: number;
  readonly idleTimeout: number;
  readonly maxLifetime: number;
  readonly connectionTimeout: number;
}

/** Connections all workers of one app share by default: Postgres allows 100, and admin tools need some. */
const BUDGET = 80;
const MOST = 10;
const LEAST = 2;

/**
 * How many processes serve the app: `WHIPPET_WORKERS` (a number or `auto`) as `whippet start --workers` sets it, else 1.
 *
 * @example
 * ```ts
 * workerCount({ WHIPPET_WORKERS: "4" }); // 4
 * ```
 */
export function workerCount(env: Readonly<Record<string, string | undefined>>): number {
  const value = env.WHIPPET_WORKERS;
  if (value === "auto") return availableParallelism();
  const count = Number(value);
  return Number.isInteger(count) && count > 0 ? count : 1;
}

/**
 * The default `max` for a number of workers: 10, or the 80-connection budget shared out, but at least 2.
 *
 * @example
 * ```ts
 * defaultMax(1); // 10
 * defaultMax(16); // 5
 * ```
 */
export function defaultMax(workers: number): number {
  return Math.min(MOST, Math.max(LEAST, Math.floor(BUDGET / workers)));
}

function seconds(value: number | DurationString | false | undefined, fallback: number, option: string): number {
  if (value === undefined) return fallback;
  if (value === false) return 0;
  return parseDuration(value, option);
}

/**
 * Checks `pool` and fills in the defaults.
 *
 * @example
 * ```ts
 * poolSettings({ max: 4 }, Bun.env); // { max: 4, idleTimeout: 60, maxLifetime: 1800, connectionTimeout: 10 }
 * ```
 */
export function poolSettings(
  pool: PoolOptions | undefined,
  env: Readonly<Record<string, string | undefined>>,
): PoolSettings {
  const max = pool?.max ?? defaultMax(workerCount(env));
  if (!Number.isSafeInteger(max) || max < 1) {
    throw new TypeError(
      `whippet: defineData.pool.max: ${JSON.stringify(max)} is not a connection count. Use a whole number of 1 or more.`,
    );
  }
  return {
    max,
    idleTimeout: seconds(pool?.idleTimeout, 60, "defineData.pool.idleTimeout"),
    maxLifetime: seconds(pool?.maxAge, 1800, "defineData.pool.maxAge"),
    connectionTimeout: seconds(pool?.timeout, 10, "defineData.pool.timeout"),
  };
}
