/**
 * `enqueue(job, payload, options)` (decision 0570): puts a job on its queue from anywhere on the server. The verb is
 * `enqueue`, not `dispatch`, because `dispatch` already sends DOM events from `@server` actions.
 */
import type { Static, TSchema } from "elysia";
import { assertJson } from "../live/json";
import { parseDuration, type DurationString } from "../session/duration";
import { checkQueueName, type Job } from "./define";
import { traceEnqueue } from "../telemetry/instrument";
import { jobsState } from "./state";

/**
 * Options of {@link enqueue}.
 *
 * @example
 * ```ts
 * const options: EnqueueOptions = { delay: "10m", priority: 10, queue: "mail", key: "welcome:42" };
 * ```
 */
export interface EnqueueOptions {
  /** Wait before the first run: seconds or a duration string. Default 0. */
  readonly delay?: number | DurationString;
  /** -100 to 100; higher runs first among due jobs. Default 0. */
  readonly priority?: number;
  /** Overrides the job's queue. */
  readonly queue?: string;
  /**
   * Idempotency key: while a job with this key is waiting, running or failed, queueing it again adds nothing and
   * answers the existing id. Up to 200 characters.
   */
  readonly key?: string;
}

/**
 * What {@link enqueue} answers.
 *
 * @example
 * ```ts
 * const result: EnqueueResult = await enqueue(welcome, { userId: 1 });
 * result.created; // true
 * ```
 */
export interface EnqueueResult {
  readonly id: string;
  /** `false` when the key matched a job already queued. */
  readonly created: boolean;
}

/** Test seam: the clock `enqueue` and the workers read. */
let clock: () => number = () => Date.now();

/**
 * Replaces the clock of the queue (`null` restores `Date.now`); for tests of delays and backoff.
 *
 * @example
 * ```ts
 * let now = 0;
 * setJobsClock(() => now);
 * ```
 */
export function setJobsClock(next: (() => number) | null): void {
  clock = next ?? (() => Date.now());
}

/**
 * The queue's current time in ms.
 *
 * @example
 * ```ts
 * const at = jobsNow();
 * ```
 */
export function jobsNow(): number {
  return clock();
}

function delayMs(delay: number | string | undefined): number {
  if (delay === undefined || delay === 0) return 0;
  return parseDuration(delay, "enqueue(...) delay") * 1000;
}

/**
 * Queues `job` with `payload`, checked against the job's schema, and wakes idle workers of this process. Resolves
 * once the job is stored; it runs later on a worker (in the app process, or `whippet jobs work`).
 *
 * @example
 * ```ts
 * import { enqueue } from "whippet-lang/jobs";
 * import welcome from "../jobs/welcome-email";
 *
 * await enqueue(welcome, { userId: 42 }, { delay: "5m", key: "welcome:42" });
 * ```
 */
export async function enqueue<S extends TSchema>(
  job: Job<S>,
  payload: Static<S>,
  options: EnqueueOptions = {},
): Promise<EnqueueResult> {
  const where = `enqueue(${JSON.stringify(job.name)})`;
  job.check(payload);
  assertJson(payload, `${where} payload`);
  const priority = options.priority ?? 0;
  if (!Number.isSafeInteger(priority) || Math.abs(priority) > 100) {
    throw new TypeError(`${where}: priority must be a whole number from -100 to 100.`);
  }
  if (options.key !== undefined && (options.key === "" || options.key.length > 200)) {
    throw new TypeError(`${where}: key must be 1 to 200 characters.`);
  }
  const queue = options.queue === undefined ? job.queue : checkQueueName(options.queue, where);
  const state = jobsState();
  state.queues.add(queue);
  await state.loading;
  const now = clock();
  // A producer span; its traceparent is stored with the job so the run links back to it (decision 0728).
  const result = await traceEnqueue(job.name, queue, (trace) =>
    state.backend.add(
      {
        name: job.name,
        queue,
        payload,
        priority,
        maxAttempts: job.maxAttempts,
        runAt: now + delayMs(options.delay),
        key: options.key ?? null,
        ...(trace === undefined ? {} : { trace }),
      },
      now,
    ),
  );
  for (const wake of state.wakers) wake();
  return result;
}
