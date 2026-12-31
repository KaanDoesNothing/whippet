/**
 * Workers (decision 0574): loops that lease a due job, run it with its timeout, and then remove it, put it back
 * with a backoff, or mark it failed. They run in the app process (`jobs: { workers: 2 }`) or in their own with
 * `whippet jobs work`. Stopping finishes the jobs in progress and leases nothing new.
 */
import { logger } from "../log/index";
import { runtimeConfig } from "../runtime-config";
import { storage } from "../storage/registry";
import type { JobRecord } from "./backend";
import { JobFailure, type Job } from "./define";
import { jobsNow } from "./enqueue";
import { traceJob } from "../telemetry/instrument";
import { activeSpan } from "../telemetry/tracer";
import { jobsState } from "./state";

/**
 * What happened to one leased job.
 *
 * @example
 * ```ts
 * const outcome: JobOutcome = "retried";
 * ```
 */
export type JobOutcome = "done" | "retried" | "failed";

/** A lease outlives the job's timeout by this much, so only a crashed worker lets one run out. */
const LEASE_MARGIN = 30_000;
const MAX_ERROR = 2000;

function message(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.length > MAX_ERROR ? `${text.slice(0, MAX_ERROR)}...` : text;
}

function leaseFor(jobs: ReadonlyMap<string, Job>): number {
  let longest = 60_000;
  for (const job of jobs.values()) longest = Math.max(longest, job.timeout);
  return longest + LEASE_MARGIN;
}

async function runWithTimeout(job: Job, record: JobRecord, stop: AbortSignal | undefined): Promise<void> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const reason = new Error(`Job ${job.name} timed out after ${String(job.timeout / 1000)} s.`);
      controller.abort(reason);
      reject(reason);
    }, job.timeout);
  });
  const onStop = (): void => {
    controller.abort(stop?.reason);
  };
  stop?.addEventListener("abort", onStop, { once: true });
  try {
    await Promise.race([
      Promise.resolve().then(() =>
        job.run(record.payload, {
          id: record.id,
          name: record.name,
          attempt: record.attempts,
          maxAttempts: record.maxAttempts,
          queue: record.queue,
          signal: controller.signal,
          storage: storage(),
          config: runtimeConfig(),
          log: logger().child({ job: record.name, jobId: record.id }),
        }),
      ),
      timedOut,
    ]);
  } finally {
    clearTimeout(timer);
    stop?.removeEventListener("abort", onStop);
  }
}

/**
 * Options of {@link processNext}.
 *
 * @example
 * ```ts
 * const options: ProcessOptions = { worker: "w1", queues: ["default"] };
 * ```
 */
export interface ProcessOptions {
  /** This worker's id, unique across processes. */
  readonly worker: string;
  /** Queues to take jobs from; default every queue known to this process. */
  readonly queues?: readonly string[];
  /** Aborts the running job's `ctx.signal`. */
  readonly signal?: AbortSignal;
  /** Called when a job fails an attempt. */
  readonly onError?: (error: unknown, record: JobRecord) => void;
}

/**
 * Leases the next due job and runs it. Resolves what happened, or `null` when nothing was due.
 *
 * @example
 * ```ts
 * while ((await processNext({ worker: "test" })) !== null);
 * ```
 */
export async function processNext(options: ProcessOptions): Promise<JobOutcome | null> {
  const state = jobsState();
  await state.loading;
  const { backend, jobs } = state;
  const queues = options.queues ?? [...state.queues];
  const record = await backend.reserve(queues, jobsNow(), leaseFor(jobs), options.worker);
  if (record === null) return null;
  return traceJob(record, () => runReserved(record, options));
}

/** Runs a leased job: checks it, runs it with its timeout, and completes, releases or fails it. */
async function runReserved(record: JobRecord, options: ProcessOptions): Promise<JobOutcome> {
  const { backend, jobs } = jobsState();
  const job = jobs.get(record.name);
  const failNow = async (reason: string): Promise<JobOutcome> => {
    await backend.fail(record.id, options.worker, reason, jobsNow());
    return "failed";
  };
  if (job === undefined) {
    return failNow(`No job is named ${JSON.stringify(record.name)}: add app/jobs/<file>.ts with defineJob.`);
  }
  try {
    // Checked again: the record may predate a deploy that changed the schema.
    job.check(record.payload);
  } catch (error) {
    return failNow(message(error));
  }
  try {
    await runWithTimeout(job, record, options.signal);
  } catch (error) {
    activeSpan()?.recordError(error);
    options.onError?.(error, record);
    if (error instanceof JobFailure || record.attempts >= record.maxAttempts) return failNow(message(error));
    await backend.release(record.id, options.worker, jobsNow() + job.delayAfter(record.attempts), message(error));
    return "retried";
  }
  await backend.complete(record.id, options.worker);
  return "done";
}

/**
 * What {@link runJobs} did.
 *
 * @example
 * ```ts
 * const ran: RunJobsResult = { done: 2, retried: 0, failed: 1 };
 * ```
 */
export type RunJobsResult = Readonly<Record<JobOutcome, number>>;

/**
 * Runs every due job in this process now, one after another, until none is due; for tests and scripts. Retries
 * wait for their backoff, so they run on a later call (move the clock with `setJobsClock`).
 *
 * @example
 * ```ts
 * import { runJobs } from "whippet-lang/jobs";
 *
 * await app.fetch("/api/signup", { method: "POST", body });
 * expect(await runJobs()).toEqual({ done: 1, retried: 0, failed: 0 });
 * ```
 */
export async function runJobs(options: { readonly queues?: readonly string[] } = {}): Promise<RunJobsResult> {
  const counts: Record<JobOutcome, number> = { done: 0, retried: 0, failed: 0 };
  for (;;) {
    const outcome = await processNext({
      worker: `run-jobs-${crypto.randomUUID()}`,
      ...(options.queues === undefined ? {} : { queues: options.queues }),
    });
    if (outcome === null) return counts;
    counts[outcome] += 1;
  }
}

/**
 * Options of {@link startWorkers}.
 *
 * @example
 * ```ts
 * const options: WorkersOptions = { concurrency: 2, pollInterval: 1000 };
 * ```
 */
export interface WorkersOptions {
  /** Jobs run at the same time in this process. Default 2. */
  readonly concurrency?: number;
  /** Queues to serve; default every queue known to this process. */
  readonly queues?: readonly string[];
  /** Longest wait in ms between looks at the queue when it was empty. Default 1000. */
  readonly pollInterval?: number;
  /** Logs a failed attempt. */
  readonly log?: (text: string) => void;
}

/**
 * Running workers.
 *
 * @example
 * ```ts
 * const workers = startWorkers({ concurrency: 2 });
 * await workers.stop();
 * ```
 */
export interface Workers {
  /** Leases nothing new and resolves once the jobs in progress finished. */
  stop(): Promise<void>;
}

/**
 * Starts `concurrency` worker loops in this process. Each sleeps while nothing is due: until the next delayed job,
 * `pollInterval` at most (other processes may queue jobs), or until a job is queued in this process.
 *
 * @example
 * ```ts
 * import { startWorkers } from "whippet-lang/jobs";
 *
 * const workers = startWorkers({ concurrency: 4, queues: ["mail"] });
 * process.on("SIGTERM", () => void workers.stop());
 * ```
 */
export function startWorkers(options: WorkersOptions = {}): Workers {
  const state = jobsState();
  const concurrency = options.concurrency ?? 2;
  const pollInterval = options.pollInterval ?? 1000;
  const log =
    options.log ??
    ((text: string) => {
      console.error(text);
    });
  const group = crypto.randomUUID().slice(0, 8);
  let stopped = false;
  const sleepers = new Set<() => void>();
  const wakeAll = (): void => {
    for (const wake of sleepers) wake();
    sleepers.clear();
  };
  state.wakers.add(wakeAll);
  const nap = async (): Promise<void> => {
    const queues = options.queues ?? [...state.queues];
    const next = await state.backend.nextRunAt(queues).catch(() => null);
    const wait = next === null ? pollInterval : Math.min(pollInterval, Math.max(0, next - jobsNow()));
    if (stopped) return;
    await new Promise<void>((done) => {
      const timer = setTimeout(finish, wait);
      function finish(): void {
        clearTimeout(timer);
        sleepers.delete(finish);
        done();
      }
      sleepers.add(finish);
    });
  };
  const loop = async (slot: number): Promise<void> => {
    const worker = `${group}-${String(slot)}`;
    while (!stopped) {
      let outcome: JobOutcome | null = null;
      try {
        outcome = await processNext({
          worker,
          ...(options.queues === undefined ? {} : { queues: options.queues }),
          onError: (error, record) => {
            log(
              `whippet: job ${record.name} (${record.id}) failed attempt ${String(record.attempts)}: ${message(error)}`,
            );
          },
        });
      } catch (error) {
        log(`whippet: jobs: the queue backend failed: ${message(error)}`);
      }
      if (outcome === null) await nap();
    }
  };
  const loops = Array.from({ length: concurrency }, (_, slot) => loop(slot));
  const stop = async (): Promise<void> => {
    stopped = true;
    wakeAll();
    await Promise.all(loops);
    state.stops.delete(stop);
    state.wakers.delete(wakeAll);
  };
  state.stops.add(stop);
  return { stop };
}

/**
 * Stops every worker group of this process and waits for their jobs in progress. Used on graceful shutdown.
 *
 * @example
 * ```ts
 * await settleJobs();
 * ```
 */
export async function settleJobs(): Promise<void> {
  await Promise.all([...jobsState().stops].map((stop) => stop()));
}
