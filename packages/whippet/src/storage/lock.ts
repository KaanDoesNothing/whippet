/**
 * `lock(name, fn, { ttl, wait })` (decisions 0701 and 0702): runs `fn` while holding a named lock that every
 * process sharing the storage respects. The lock lives in the driver that holds the key `locks:<name>`: memory
 * (this process only), SQLite (one machine), Redis or Postgres (several machines).
 */
import { logger } from "../log/index";
import { parseDuration, type DurationString } from "../session/duration";
import type { DriverLease } from "./driver";
import { rootStorage } from "./registry";
import type { RootStorage } from "./storage";

/**
 * Options of {@link lock}.
 *
 * @example
 * ```ts
 * const options: LockOptions = { ttl: "1m", wait: "5s" };
 * ```
 */
export interface LockOptions {
  /**
   * How long the lock outlives a holder that stopped answering (a crashed process): seconds or `"1m"`. While `fn`
   * runs the lock is renewed, so `fn` may take longer. Defaults to `"30s"`.
   */
  readonly ttl?: number | DurationString;
  /** How long to wait for a lock someone else holds: seconds or `"5s"`. Defaults to `0`, not waiting. */
  readonly wait?: number | DurationString;
  /** The storage to lock in. Defaults to the app's (`storage()`). */
  readonly storage?: RootStorage;
}

/**
 * What `fn` receives while it holds the lock.
 *
 * @example
 * ```ts
 * await lock("import", async ({ fence, signal }) => importRows({ fence, signal }));
 * ```
 */
export interface LockHold {
  /**
   * A number that grows every time the lock is taken. Store it with what `fn` writes and refuse writes with a
   * smaller one, and a holder that lost the lock cannot overwrite the work of the next one (fencing).
   */
  readonly fence: number;
  /** Aborted when the lock was lost: a renewal failed, so another process may hold it now. */
  readonly signal: AbortSignal;
}

/**
 * The outcome of {@link lock}: `fn`'s value, or `acquired: false` when someone else held the lock for longer
 * than `wait`.
 *
 * @example
 * ```ts
 * const result: LockResult<number> = await lock("count", () => 1);
 * if (result.acquired) console.log(result.value);
 * ```
 */
export type LockResult<T> = { readonly acquired: true; readonly value: T } | { readonly acquired: false };

/** The default time a lock outlives a holder that stopped renewing it. */
export const DEFAULT_LOCK_TTL = 30;

const seconds = (value: number | DurationString | undefined, fallback: number, option: string): number =>
  value === undefined ? fallback : value === 0 ? 0 : parseDuration(value, option);

function checkName(name: string): string {
  if (typeof name !== "string" || name.trim() === "" || name.length > 200) {
    throw new TypeError(`lock(${JSON.stringify(name)}): a lock name is 1 to 200 characters, such as "reports:daily".`);
  }
  return `locks:${name}`;
}

function lockingDriver(store: RootStorage, key: string): (ttl: number) => Promise<DriverLease | null> {
  const found = store.locate(key);
  const acquire = found.driver.acquire?.bind(found.driver);
  if (acquire === undefined) {
    throw new TypeError(
      `whippet: storage: the ${found.driver.name} driver cannot hold locks. Mount a "memory", "sqlite", "redis" ` +
        `or "postgres" driver at "locks" (storage: { locks: { driver: "sqlite", path: "data/locks.sqlite" } }).`,
    );
  }
  return (ttl) => acquire(found.key, ttl);
}

/**
 * Takes a lock and keeps renewing it until `release()`; `null` when it is held elsewhere after `wait`. The
 * building block of {@link lock}, for callers that hold a lock across several steps, such as the scheduler.
 *
 * @example
 * ```ts
 * const held = await acquireLock("tasks:report", { ttl: "1m" });
 * if (held) await held.release();
 * ```
 */
export async function acquireLock(
  name: string,
  options: LockOptions = {},
): Promise<(LockHold & { release(): Promise<void>; stopRenewing(): void }) | null> {
  const ttl = seconds(options.ttl, DEFAULT_LOCK_TTL, "lock({ ttl })") * 1000;
  if (ttl === 0) throw new RangeError("lock({ ttl }): use at least one second.");
  const wait = seconds(options.wait, 0, "lock({ wait })") * 1000;
  const acquire = lockingDriver(options.storage ?? rootStorage(), checkName(name));
  const deadline = Date.now() + wait;
  let pause = 25;
  let lease: DriverLease | null = await acquire(ttl);
  while (lease === null && Date.now() < deadline) {
    await Bun.sleep(Math.min(pause, Math.max(1, deadline - Date.now())));
    pause = Math.min(pause * 2, 1000);
    lease = await acquire(ttl);
  }
  if (lease === null) return null;
  const held = lease;
  const controller = new AbortController();
  const lost = (reason: unknown): void => {
    // Once lost, another holder may have the lock: renewing again could steal it back, and a closed storage
    // would fail on every tick.
    stopRenewing();
    controller.abort(reason);
  };
  // Renewed three times per ttl, so one slow renewal does not lose the lock. The renewal runs inside a promise
  // chain, so a driver that throws instead of rejecting (SQLite after its database closed) aborts the signal
  // rather than escaping the timer as an uncaught error that would take the process down.
  const timer = setInterval(() => {
    Promise.resolve(ttl)
      .then((more) => held.renew(more))
      .then(
        (kept) => {
          if (!kept) lost(new Error(`lock ${name} was lost`));
        },
        (error: unknown) => {
          lost(error);
        },
      );
  }, ttl / 3);
  timer.unref();
  function stopRenewing(): void {
    clearInterval(timer);
  }
  return {
    fence: held.fence,
    signal: controller.signal,
    stopRenewing,
    async release() {
      stopRenewing();
      await held.release();
    },
  };
}

/**
 * Runs `fn` while holding the lock `name`, so only one caller at a time runs it, across every process that shares
 * the storage. Resolves `{ acquired: true, value }`, or `{ acquired: false }` without running `fn` when another
 * holder kept the lock for longer than `wait`. The lock is renewed while `fn` runs and released after it, also when
 * it throws; a holder that crashes frees it after `ttl`.
 *
 * Throws when the storage that holds `locks:` cannot lock (the `fs` driver): mount another driver at `locks`.
 *
 * @example
 * ```ts
 * import { lock } from "whippet-lang/storage";
 *
 * const result = await lock("reports:daily", async () => sendReports(), { ttl: "2m" });
 * if (!result.acquired) console.log("another process is sending them");
 * ```
 */
export async function lock<T>(
  name: string,
  fn: (hold: LockHold) => T | Promise<T>,
  options: LockOptions = {},
): Promise<LockResult<T>> {
  const held = await acquireLock(name, options);
  if (held === null) return { acquired: false };
  try {
    return { acquired: true, value: await fn({ fence: held.fence, signal: held.signal }) };
  } finally {
    await held.release().catch((error: unknown) => {
      // The lock expires by itself after its ttl; failing to release early must not hide fn's own outcome.
      logger().warn("a lock could not be released", { lock: name, error });
    });
  }
}
