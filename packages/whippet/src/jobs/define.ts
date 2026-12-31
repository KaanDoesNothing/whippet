/**
 * `defineJob` (decision 0570): a named piece of background work with a `t` schema for its payload, retries with
 * backoff, and a timeout. Defining a job registers it by name, so a worker that pulls a record off the queue finds
 * the code to run.
 */
import { getSchemaValidator, type Static, type TSchema } from "elysia";
import type { RuntimeConfig } from "../index";
import { parseDuration, type DurationString } from "../session/duration";
import type { Storage } from "../storage/storage";
import type { Logger } from "../log/logger";
import { jobsState } from "./state";

/**
 * What a job's `run` receives next to its payload.
 *
 * @example
 * ```ts
 * const run = (payload: { id: number }, ctx: JobContext) => ctx.attempt;
 * ```
 */
export interface JobContext {
  /** The job record's id. */
  readonly id: string;
  /** The job's name, such as `emails:welcome`. */
  readonly name: string;
  /** 1 on the first run, 2 on the first retry, and so on. */
  readonly attempt: number;
  /** Retries included: `retries + 1`. */
  readonly maxAttempts: number;
  /** The queue it came from. */
  readonly queue: string;
  /** Aborted when the job runs past its timeout or the worker is told to stop at once. */
  readonly signal: AbortSignal;
  /** The app's storage. */
  readonly storage: Storage;
  /** The app's runtime config. */
  readonly config: RuntimeConfig;
  /** The app's logger, with `job` and `jobId` on every record, as `ctx.log` has the request id (decision 0625). */
  readonly log: Logger;
}

/**
 * How long to wait before a retry: a fixed duration, or `{ type, delay, max, factor }`. Exponential waits grow by
 * `factor` after each failed attempt (`delay`, `2 × delay`, `4 × delay` ...) up to `max`.
 *
 * @example
 * ```ts
 * const backoff: Backoff = { type: "exponential", delay: "10s", max: "1h" };
 * ```
 */
export type Backoff =
  | number
  | DurationString
  | {
      readonly type?: "exponential" | "fixed";
      readonly delay?: number | DurationString;
      readonly max?: number | DurationString;
      /** How much longer each exponential wait is than the one before. Default 2. */
      readonly factor?: number;
    };

/**
 * What {@link defineJob} takes.
 *
 * @example
 * ```ts
 * const definition: JobDefinition<typeof schema> = { name: "ping", schema, run: () => undefined };
 * ```
 */
export interface JobDefinition<S extends TSchema = TSchema> {
  /** Unique name, letters, digits and `:._-`, such as `emails:welcome`. Records in the queue carry it. */
  readonly name: string;
  /** The payload's `t` schema, checked when the job is queued and again before it runs. */
  readonly schema?: S;
  /** Runs after the first failure; `retries: 3` means at most four runs. Default 3. */
  readonly retries?: number;
  /** Wait before each retry. Default `{ type: "exponential", delay: "5s", max: "1h" }`. */
  readonly backoff?: Backoff;
  /** A run longer than this fails (and is retried). Default `"60s"`. */
  readonly timeout?: number | DurationString;
  /** The queue it goes to unless `enqueue` names another. Default `"default"`. */
  readonly queue?: string;
  /** Does the work. Throwing fails the attempt. */
  readonly run: (payload: Static<S>, ctx: JobContext) => unknown;
}

/**
 * A defined job: its settings resolved to numbers.
 *
 * @example
 * ```ts
 * const job: Job<typeof schema> = defineJob({ name: "ping", schema, run: () => undefined });
 * job.maxAttempts; // 4
 * ```
 */
export interface Job<S extends TSchema = TSchema> {
  readonly name: string;
  readonly schema: S | undefined;
  readonly maxAttempts: number;
  /** Milliseconds. */
  readonly timeout: number;
  readonly queue: string;
  /** Milliseconds to wait after failed attempt `attempt` (1-based). */
  readonly delayAfter: (attempt: number) => number;
  /** Throws a `TypeError` naming the job when the payload does not match the schema. */
  readonly check: (payload: unknown) => void;
  readonly run: (payload: Static<S>, ctx: JobContext) => unknown;
}

const NAME = /^[A-Za-z0-9][\w:.-]{0,99}$/;

/**
 * Checks a queue name: what `queue` options accept.
 *
 * @example
 * ```ts
 * checkQueueName("mail", "enqueue(...)"); // "mail"
 * ```
 */
export function checkQueueName(queue: string, where: string): string {
  if (!NAME.test(queue)) {
    throw new TypeError(`${where}: queue ${JSON.stringify(queue)} must be letters, digits and ":._-", such as "mail".`);
  }
  return queue;
}

/** The fallbacks of {@link backoffDelays}, in seconds for `delay` and `max`. */
interface BackoffDefaults {
  readonly delay: number;
  readonly max: number;
  readonly factor: number;
}

const JOB_BACKOFF: BackoffDefaults = { delay: 5, max: 3600, factor: 2 };

/**
 * Resolves a {@link Backoff} to the wait in milliseconds after failed attempt `attempt` (1-based). Jobs and the
 * mailer's direct sends share it (decision 0642), so `backoff` means the same thing wherever it appears.
 *
 * @example
 * ```ts
 * const after = backoffDelays({ delay: "1s", factor: 4 }, "email.backoff");
 * after(2); // 4000
 * ```
 */
export function backoffDelays(
  backoff: Backoff | undefined,
  where: string,
  defaults: BackoffDefaults = JOB_BACKOFF,
): (attempt: number) => number {
  if (typeof backoff === "number" || typeof backoff === "string") {
    const fixed = parseDuration(backoff, where) * 1000;
    return () => fixed;
  }
  const delay = parseDuration(backoff?.delay ?? defaults.delay, `${where}.delay`) * 1000;
  const max = parseDuration(backoff?.max ?? defaults.max, `${where}.max`) * 1000;
  if (backoff?.type === "fixed") return () => delay;
  const factor = backoff?.factor ?? defaults.factor;
  if (!Number.isFinite(factor) || factor < 1 || factor > 10)
    throw new TypeError(`${where}.factor: must be from 1 to 10.`);
  return (attempt) => Math.min(max, delay * factor ** Math.max(0, attempt - 1));
}

/**
 * Thrown from a job's `run`, fails the job for good: no retries, whatever `retries` says. For problems another try
 * cannot fix, such as a refused address.
 *
 * @example
 * ```ts
 * if (user === null) throw new JobFailure(`User ${String(userId)} no longer exists.`);
 * ```
 */
export class JobFailure extends Error {
  override readonly name = "JobFailure";
}

/**
 * Turns a schema into a check that throws a developer error naming `where` and the first problem.
 *
 * @example
 * ```ts
 * payloadCheck(t.Object({ id: t.Number() }), "emit(\"user.registered\")")({ id: "1" }); // TypeError
 * ```
 */
export function payloadCheck(schema: TSchema | undefined, where: string): (payload: unknown) => void {
  if (schema === undefined) return () => undefined;
  const validator = getSchemaValidator(schema);
  return (payload) => {
    if (validator.Check(payload)) return;
    const first = validator.Errors(payload).First();
    const path = first?.path === undefined || first.path === "" ? "" : ` at ${first.path}`;
    throw new TypeError(
      `${where}: the payload does not match its schema${path}: ${first?.message ?? "invalid value"}. ` +
        "Send what the schema describes.",
    );
  };
}

/**
 * Declares a job in `app/jobs/<name>.ts` and registers it by name. Nothing runs until the job is queued with
 * `enqueue` and a worker picks it up.
 *
 * @example
 * ```ts
 * // app/jobs/welcome-email.ts
 * import { t } from "elysia";
 * import { defineJob } from "whippet-lang/jobs";
 *
 * export default defineJob({
 *   name: "emails:welcome",
 *   schema: t.Object({ userId: t.Number() }),
 *   retries: 5,
 *   backoff: { type: "exponential", delay: "10s" },
 *   timeout: "30s",
 *   async run({ userId }, ctx) {
 *     console.log(`welcome ${String(userId)}, attempt ${String(ctx.attempt)}`);
 *   },
 * });
 * ```
 */
export function defineJob<S extends TSchema = TSchema>(definition: JobDefinition<S>): Job<S> {
  const label = `defineJob(${JSON.stringify(definition.name)})`;
  if (typeof definition.name !== "string" || !NAME.test(definition.name)) {
    throw new TypeError(`${label}: \`name\` must be letters, digits and ":._-", such as "emails:welcome".`);
  }
  if (typeof definition.run !== "function") throw new TypeError(`${label}: \`run\` must be a function.`);
  const retries = definition.retries ?? 3;
  if (!Number.isSafeInteger(retries) || retries < 0 || retries > 100) {
    throw new TypeError(`${label}: \`retries\` must be a whole number from 0 to 100.`);
  }
  const job: Job<S> = Object.freeze({
    name: definition.name,
    schema: definition.schema,
    maxAttempts: retries + 1,
    timeout: parseDuration(definition.timeout ?? 60, `${label} timeout`) * 1000,
    queue: checkQueueName(definition.queue ?? "default", label),
    delayAfter: backoffDelays(definition.backoff, `${label} backoff`),
    check: payloadCheck(definition.schema, `job ${JSON.stringify(definition.name)}`),
    run: definition.run,
  });
  // A job file imported again (a reload in development) replaces the earlier definition.
  // Stored without its schema type: the registry hands jobs payloads it checked with `check`.
  jobsState().jobs.set(job.name, job as unknown as Job);
  jobsState().queues.add(job.queue);
  return job;
}
