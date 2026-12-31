/**
 * The queue backend contract (decision 0571): what a worker needs from memory, SQLite or Redis. A reserved job is
 * leased: it carries `lockedUntil`, and a lease that runs out (the worker crashed or was killed) puts the job back
 * for another worker, counting the lost run as an attempt.
 */

/**
 * Where a job is.
 *
 * @example
 * ```ts
 * const state: JobState = "waiting";
 * ```
 */
export type JobState = "waiting" | "running" | "failed";

/**
 * A job in the queue. Finished jobs are removed.
 *
 * @example
 * ```ts
 * const record: JobRecord = await backend.reserve(["default"], Date.now(), 90_000, "w1");
 * ```
 */
export interface JobRecord {
  readonly id: string;
  readonly name: string;
  readonly queue: string;
  /** JSON. */
  readonly payload: unknown;
  /** Higher runs first among due jobs. */
  readonly priority: number;
  /** Runs started so far, including the one in progress. */
  readonly attempts: number;
  readonly maxAttempts: number;
  /** Not run before this time (ms since the epoch). */
  readonly runAt: number;
  readonly state: JobState;
  readonly lockedUntil: number | null;
  readonly lockedBy: string | null;
  /** The idempotency key it was queued with. */
  readonly key: string | null;
  /** The last failure's message. */
  readonly error: string | null;
  readonly createdAt: number;
  /** When it failed for good. */
  readonly failedAt: number | null;
  /** The `traceparent` of the span that queued it, so its run links back to the request (decision 0728). */
  readonly trace?: string;
}

/**
 * A job to add.
 *
 * @example
 * ```ts
 * const job: NewJob = { name: "ping", queue: "default", payload: {}, priority: 0, maxAttempts: 4, runAt: Date.now(), key: null };
 * ```
 */
export interface NewJob {
  readonly name: string;
  readonly queue: string;
  readonly payload: unknown;
  readonly priority: number;
  readonly maxAttempts: number;
  readonly runAt: number;
  readonly key: string | null;
  /** The `traceparent` of the span that queued it, so its run links back to the request (decision 0728). */
  readonly trace?: string;
}

/**
 * Counts by state, for the DevTools and `whippet jobs list`.
 *
 * @example
 * ```ts
 * const counts: JobCounts = { waiting: 3, running: 1, failed: 0 };
 * ```
 */
export type JobCounts = Readonly<Record<JobState, number>>;

/**
 * A queue backend. Every method is safe to call from several workers at once; `reserve` hands one job to one
 * worker only, also across processes for SQLite and Redis.
 *
 * @example
 * ```ts
 * const backend: QueueBackend = memoryBackend();
 * ```
 */
export interface QueueBackend {
  readonly name: string;
  /**
   * Adds a job. With a `key` that a waiting, running or failed job already has, adds nothing and answers that
   * job's id with `created: false`.
   */
  add(job: NewJob, now: number): Promise<{ readonly id: string; readonly created: boolean }>;
  /**
   * Leases the next due job of `queues` to `worker` until `now + lease`: highest priority first, then oldest
   * `runAt`. Leases that ran out are released first; one whose job used every attempt fails it.
   */
  reserve(queues: readonly string[], now: number, lease: number, worker: string): Promise<JobRecord | null>;
  /** Removes a finished job, if `worker` still holds it. */
  complete(id: string, worker: string): Promise<void>;
  /** Puts a failed attempt back to run at `runAt`, if `worker` still holds it. */
  release(id: string, worker: string, runAt: number, error: string): Promise<void>;
  /** Marks a job failed for good, if `worker` still holds it. */
  fail(id: string, worker: string, error: string, now: number): Promise<void>;
  /** Jobs in `state`, newest first for failed ones and next to run first otherwise. */
  list(state: JobState, limit: number): Promise<JobRecord[]>;
  counts(): Promise<JobCounts>;
  /** The earliest `runAt` of a waiting job in `queues`, or `null`. */
  nextRunAt(queues: readonly string[]): Promise<number | null>;
  /** Queues failed jobs again with fresh attempts: one by id, or all. Answers how many. */
  retryFailed(id: string | null, now: number): Promise<number>;
  /** Deletes failed jobs: one by id, or all. Answers how many. */
  flushFailed(id: string | null): Promise<number>;
  close(): Promise<void>;
}

/**
 * The message a lease that ran out leaves on its job.
 *
 * @example
 * ```ts
 * LEASE_EXPIRED; // "The worker stopped before the job finished (its lease ran out)."
 * ```
 */
export const LEASE_EXPIRED = "The worker stopped before the job finished (its lease ran out).";

/**
 * Orders due jobs: priority first, then `runAt`, then creation.
 *
 * @example
 * ```ts
 * waiting.sort(byTurn);
 * ```
 */
export function byTurn(a: JobRecord, b: JobRecord): number {
  return b.priority - a.priority || a.runAt - b.runAt || a.createdAt - b.createdAt;
}
