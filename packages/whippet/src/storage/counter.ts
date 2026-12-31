/**
 * Fixed-window counters for rate limits (decision 0705). When the driver that holds `ratelimit:` is shared
 * (SQLite, Redis, Postgres), every process counts in it with one atomic step, so a limit means the same with one
 * process or ten. Otherwise, or while the shared storage fails, the count stays in this process.
 */
import { logger } from "../log/index";
import type { WindowCount } from "./driver";
import { windowCounts } from "./memory";
import { rootStorage } from "./registry";
import type { RootStorage } from "./storage";

/**
 * Counts one hit for a key and resolves the count in the current window and when it ends.
 *
 * @example
 * ```ts
 * const hit: WindowCounter = windowCounter("login", 60_000);
 * const { count } = await hit("203.0.113.7");
 * ```
 */
export type WindowCounter = (key: string) => Promise<WindowCount>;

/** A storage key segment for any text: keys may hold `:` and `/`, which storage reads as separators. */
function digest(text: string): string {
  return new Bun.CryptoHasher("sha256").update(text).digest("base64url").slice(0, 22);
}

/**
 * Creates a counter of fixed windows of `window` milliseconds under `ratelimit:<name>:`. `store` picks the storage
 * (the app's by default), read on every count so a counter made at import time follows the app's config.
 *
 * @example
 * ```ts
 * const hit = windowCounter("sign-in", 15 * 60_000);
 * if ((await hit(`ip:${address}`)).count > 10) return tooMany();
 * ```
 */
export function windowCounter(name: string, window: number, store: () => RootStorage = rootStorage): WindowCounter {
  const local = windowCounts();
  let warnedAt = 0;
  return async (key) => {
    const full = `ratelimit:${name}:${digest(key)}`;
    const { driver, key: inner } = store().locate(full);
    if (driver.shared === true && driver.increment !== undefined) {
      try {
        return await driver.increment(inner, window);
      } catch (error) {
        // A rate limit must not take the site down with its storage; count here meanwhile, warning once a minute.
        if (Date.now() - warnedAt > 60_000) {
          warnedAt = Date.now();
          logger().warn("the shared rate-limit storage failed; counting in this process", { error });
        }
      }
    }
    return local(full, window);
  };
}
