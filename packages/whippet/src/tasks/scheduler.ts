/**
 * The task scheduler (decision 0418): one timer per cron expression of `scheduledTasks`, started when the server
 * listens and stopped with it. A task still running when its next time comes is skipped, not started twice; on
 * shutdown the server waits for running tasks within its graceful-shutdown timeout (decision 0304).
 *
 * Every process runs the timers, and locks decide which one runs each scheduled time (decision 0704): a lock per
 * run, kept after the run so a process whose clock is a little late does not run it again, and a lock per task
 * while it runs, so a slow run is not overlapped from another process.
 */
import { acquireLock } from "../storage/lock";
import { nextRun, parseCron, type Cron } from "./cron";
import { isTaskRunning, runTask, settleTasks, taskNames, type RunTaskOptions } from "./task";
import { logger } from "../log/index";

/**
 * The `scheduledTasks` option: cron expressions and the tasks they start.
 *
 * @example
 * ```ts
 * const scheduledTasks: ScheduledTasks = { "0 * * * *": ["cleanup"], "@daily": "reports:send" };
 * ```
 */
export type ScheduledTasks = Readonly<Record<string, string | readonly string[]>>;

/**
 * A running schedule.
 *
 * @example
 * ```ts
 * const scheduler: Scheduler = startScheduler(plan);
 * await scheduler.stop();
 * ```
 */
export interface Scheduler {
  /** Clears the timers and resolves once running tasks have finished. */
  stop(): Promise<void>;
}

/** A checked schedule: each cron with its task names. */
export type SchedulePlan = readonly { readonly cron: Cron; readonly tasks: readonly string[] }[];

/**
 * Checks the `scheduledTasks` option against the known tasks: every expression must parse and every name must be
 * a task in `app/tasks`. Throws a `whippet: scheduledTasks[...]` error otherwise.
 *
 * @example
 * ```ts
 * const plan = planSchedule({ "0 * * * *": ["cleanup"] }, ["cleanup"]);
 * ```
 */
export function planSchedule(option: unknown, known: readonly string[] = taskNames()): SchedulePlan {
  if (option === undefined) return [];
  if (typeof option !== "object" || option === null || Array.isArray(option)) {
    throw new TypeError('whippet: scheduledTasks: must be an object such as { "0 * * * *": ["cleanup"] }.');
  }
  return Object.entries(option).map(([expression, value]: [string, unknown]) => {
    const tasks: unknown[] = Array.isArray(value) ? value : [value];
    for (const name of tasks) {
      if (typeof name !== "string" || !known.includes(name)) {
        throw new TypeError(
          `whippet: scheduledTasks[${JSON.stringify(expression)}]: ${JSON.stringify(name)} is not a task. ` +
            `Add app/tasks/${typeof name === "string" ? name.replaceAll(":", "/") : "<name>"}.ts or fix the name.`,
        );
      }
    }
    // Every item was checked to be a string above.
    return { cron: parseCron(expression), tasks: tasks as string[] };
  });
}

/** setTimeout holds at most about 24.8 days; longer waits re-arm. */
const MAX_DELAY = 2 ** 31 - 1;

/**
 * Options of {@link startScheduler}; replaceable for tests.
 *
 * @example
 * ```ts
 * const options: SchedulerOptions = { log: console.log, run: runTask };
 * ```
 */
export interface SchedulerOptions {
  readonly log?: (text: string) => void;
  readonly error?: (error: unknown, task: string) => void;
  readonly run?: (name: string, options: RunTaskOptions) => Promise<unknown>;
  readonly now?: () => Date;
  /** The longest single timer in ms; longer waits re-arm. Defaults to the most `setTimeout` holds (24.8 days). */
  readonly maxDelay?: number;
  /** Takes a lock across processes; `null` when another process has it. Defaults to the app's storage. */
  readonly lock?: (name: string, ttl: number) => Promise<SchedulerLock | null>;
}

/**
 * A lock the scheduler holds (decision 0704).
 *
 * @example
 * ```ts
 * const held: SchedulerLock = { release: async () => undefined, stopRenewing: () => undefined };
 * ```
 */
export interface SchedulerLock {
  /** Gives the lock up now. */
  release(): Promise<void>;
  /** Keeps the lock until its ttl runs out, without renewing it. */
  stopRenewing(): void;
}

/** How long a run's lock outlives the run, in seconds: more than any clock difference between two servers. */
export const RUN_LOCK_TTL = 600;
/** How long the lock of a running task outlives a process that died while running it, in seconds. */
export const RUNNING_LOCK_TTL = 60;

let warnedNoLocks = false;

/**
 * The default lock of the scheduler: the app's storage. A storage that cannot lock (the `fs` driver at `locks`)
 * runs the schedule without locks, as before, and says so once.
 */
async function storageLock(name: string, ttl: number): Promise<SchedulerLock | null> {
  try {
    return await acquireLock(name, { ttl });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    if (!warnedNoLocks) {
      warnedNoLocks = true;
      logger().warn("scheduled tasks run without locks: every process runs them", { reason: error.message });
    }
    return { release: () => Promise.resolve(), stopRenewing: () => undefined };
  }
}

/**
 * Options of {@link runScheduled}: those of the scheduler, and whether the caller began to stop.
 *
 * @example
 * ```ts
 * const options: RunScheduledOptions = { stopped: () => false };
 * ```
 */
export interface RunScheduledOptions extends Omit<SchedulerOptions, "error" | "now" | "maxDelay"> {
  /** True once the caller is stopping: a run whose locks were just taken is left to another process. */
  readonly stopped?: () => boolean;
}

/**
 * Runs the scheduled time `at` of task `name` unless this or another process already runs it (decision 0704): takes
 * the run's lock (kept afterwards) and the task's running lock (released afterwards). Resolves `"ran"` or
 * `"skipped"`; a failing task rejects. The scheduler calls it for each timer, and `whippet build --preset vercel`'s
 * function for each Vercel Cron request (decision 0780).
 *
 * @example
 * ```ts
 * await runScheduled("cleanup", new Date("2026-12-31T03:00:00Z")); // "ran"
 * ```
 */
export async function runScheduled(
  name: string,
  at: Date,
  options: RunScheduledOptions = {},
): Promise<"ran" | "skipped"> {
  const log =
    options.log ??
    ((text: string) => {
      console.log(text);
    });
  const takeLock = options.lock ?? storageLock;
  if (isTaskRunning(name)) {
    log(`whippet: task ${name} is still running; skipped the run of ${at.toISOString()}.`);
    return "skipped";
  }
  // Another process took this run: nothing to do here.
  const runLock = await takeLock(`tasks:${name}:run:${at.toISOString()}`, RUN_LOCK_TTL);
  if (runLock === null) return "skipped";
  const running = await takeLock(`tasks:${name}:running`, RUNNING_LOCK_TTL);
  if (running === null) {
    runLock.stopRenewing();
    log(`whippet: task ${name} is still running in another process; skipped the run of ${at.toISOString()}.`);
    return "skipped";
  }
  if (options.stopped?.() === true) {
    // The server began to stop while the locks were taken: leave this run to a process that keeps running.
    await Promise.all([runLock.release(), running.release()]);
    return "skipped";
  }
  try {
    await (options.run ?? runTask)(name, { scheduledTime: at });
    return "ran";
  } finally {
    runLock.stopRenewing();
    await running.release();
  }
}

/**
 * Starts timers for every cron of `plan`. Each fires at its next time, starts its tasks that are not already
 * running, and re-arms.
 *
 * @example
 * ```ts
 * const scheduler = startScheduler(planSchedule(config.scheduledTasks));
 * process.on("SIGTERM", () => void scheduler.stop());
 * ```
 */
export function startScheduler(plan: SchedulePlan, options: SchedulerOptions = {}): Scheduler {
  const log =
    options.log ??
    ((text: string) => {
      console.log(text);
    });
  const error =
    options.error ??
    ((reason: unknown, task: string) => {
      logger().error("task failed", { task, error: reason });
    });
  const now = options.now ?? (() => new Date());
  const maxDelay = options.maxDelay ?? MAX_DELAY;
  let stopped = false;
  const fire = async (name: string, at: Date): Promise<void> => {
    await runScheduled(name, at, { ...options, log, stopped: () => stopped });
  };
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const arm = (cron: Cron, tasks: readonly string[], at: Date | null): void => {
    if (stopped || at === null) return;
    const delay = at.getTime() - now().getTime();
    const timer = setTimeout(
      () => {
        timers.delete(timer);
        if (delay > maxDelay) {
          arm(cron, tasks, at);
          return;
        }
        for (const name of tasks) {
          fire(name, at).catch((reason: unknown) => {
            error(reason, name);
          });
        }
        arm(cron, tasks, nextRun(cron, at));
      },
      Math.max(0, Math.min(delay, maxDelay)),
    );
    timers.add(timer);
  };
  for (const { cron, tasks } of plan) arm(cron, tasks, nextRun(cron, now()));
  return {
    async stop() {
      stopped = true;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      await settleTasks();
    },
  };
}
