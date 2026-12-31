/**
 * `whippet-lang/jobs` (decisions 0570 to 0575): background jobs. Define them in `app/jobs` with `defineJob`, queue
 * them with `enqueue`, and let workers run them with retries, backoff and timeouts, on a memory, SQLite or Redis
 * queue.
 *
 * @example
 * ```ts
 * import { enqueue } from "whippet-lang/jobs";
 * import welcome from "../jobs/welcome-email";
 *
 * await enqueue(welcome, { userId: 42 });
 * ```
 */
export { defineJob, JobFailure, type Backoff, type Job, type JobContext, type JobDefinition } from "./define";
export { enqueue, setJobsClock, type EnqueueOptions, type EnqueueResult } from "./enqueue";
export {
  processNext,
  runJobs,
  settleJobs,
  startWorkers,
  type JobOutcome,
  type ProcessOptions,
  type RunJobsResult,
  type Workers,
  type WorkersOptions,
} from "./worker";
export { memoryBackend } from "./memory";
export { sqliteBackend, type SqliteBackendOptions } from "./sqlite";
export { redisBackend, type RedisBackendOptions } from "./redis";
export type { JobCounts, JobRecord, JobState, NewJob, QueueBackend } from "./backend";
export type { JobsOption, JobsOptions } from "./config";
