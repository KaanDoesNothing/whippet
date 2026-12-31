/**
 * The task scheduler (decision 0418): one timer per cron expression of `scheduledTasks`, started when the server
 * listens and stopped with it. A task still running when its next time comes is skipped, not started twice; on
 * shutdown the server waits for running tasks within its graceful-shutdown timeout (decision 0304).
 */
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
  const run = options.run ?? runTask;
  const now = options.now ?? (() => new Date());
  const maxDelay = options.maxDelay ?? MAX_DELAY;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let stopped = false;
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
          if (isTaskRunning(name)) {
            log(`whippet: task ${name} is still running; skipped the run of ${at.toISOString()}.`);
            continue;
          }
          run(name, { scheduledTime: at }).catch((reason: unknown) => {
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
