/**
 * Tasks (decision 0417): `app/tasks/**.ts` files that default-export `defineTask({ meta, run })`. A task's name is
 * its path without the extension, with `/` written as `:` (`app/tasks/db/cleanup.ts` is `db:cleanup`). Tasks run
 * on a schedule (`scheduledTasks`), from `whippet task run <name>`, or from code with `runTask()`; one run of a
 * task at a time per process.
 */
import { existsSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type { RuntimeConfig } from "../index";
import { runtimeConfig } from "../runtime-config";
import { storage } from "../storage/registry";
import type { Storage } from "../storage/storage";
import { logger } from "../log/index";
import type { Logger } from "../log/logger";

/**
 * What a task's `run` receives.
 *
 * @example
 * ```ts
 * const run = async ({ payload, storage }: TaskEvent<{ days: number }>) => storage.clear(`logs:${payload.days}`);
 * ```
 */
export interface TaskEvent<Payload = unknown> {
  /** The task's name, such as `db:cleanup`. */
  readonly name: string;
  /** What the caller passed: `{}` from a schedule, `--payload` JSON from the command line. */
  readonly payload: Payload;
  /** When a schedule started this run; absent for manual runs. */
  readonly scheduledTime?: Date;
  /** The app's storage. */
  readonly storage: Storage;
  /** The app's runtime config. */
  readonly config: RuntimeConfig;
  /** The app's logger, with `task` on every record, as `ctx.log` has the request id (decision 0625). */
  readonly log: Logger;
}

/**
 * A task: `meta` describes it, `run` does the work and may return a JSON result.
 *
 * @example
 * ```ts
 * const task: TaskDefinition = { meta: { description: "Deletes old sessions" }, run: () => ({ deleted: 0 }) };
 * ```
 */
export interface TaskDefinition<Payload = unknown, Result = unknown> {
  readonly meta?: { readonly name?: string; readonly description?: string };
  readonly run: (event: TaskEvent<Payload>) => Result | Promise<Result>;
}

/**
 * Declares a task in `app/tasks/<name>.ts`. Returns its argument, frozen; nothing runs until the task is started.
 *
 * @example
 * ```ts
 * // app/tasks/cleanup.ts
 * import { defineTask } from "whippet-lang/app";
 *
 * export default defineTask({
 *   meta: { description: "Removes expired cache entries" },
 *   async run({ storage }) {
 *     const keys = await storage.keys("cache");
 *     return { checked: keys.length };
 *   },
 * });
 * ```
 */
export function defineTask<Payload = unknown, Result = unknown>(
  task: TaskDefinition<Payload, Result>,
): TaskDefinition<Payload, Result> {
  if (typeof task.run !== "function") throw new TypeError("whippet: defineTask: `run` must be a function.");
  return Object.freeze(task);
}

/** Task files by name, found at startup; imported when a task first runs. */
export type TaskTable = ReadonlyMap<string, string>;

const TASK_FILE = /^(?!_)[^.]+\.(?:ts|js)$/;

/**
 * Lists the tasks in `dir` (usually `app/tasks`): every `.ts` or `.js` file, in subfolders too, except files whose
 * name starts with `_` and test files.
 *
 * @example
 * ```ts
 * scanTasks("/srv/app/app/tasks"); // Map { "cleanup" => ".../cleanup.ts", "db:migrate" => ".../db/migrate.ts" }
 * ```
 */
export function scanTasks(dir: string): TaskTable {
  const tasks = new Map<string, string>();
  const walk = (folder: string): void => {
    if (!existsSync(folder)) return;
    for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = join(folder, entry.name);
      if (entry.isDirectory() && !entry.name.startsWith(".")) walk(path);
      else if (entry.isFile() && TASK_FILE.test(entry.name)) {
        const name = relative(dir, path)
          .replace(/\.(?:ts|js)$/, "")
          .split(sep)
          .join(":");
        tasks.set(name, path);
      }
    }
  };
  walk(dir);
  return tasks;
}

/**
 * The task files of a project, relative to its root, for `whippet build` to bundle.
 *
 * @example
 * ```ts
 * taskFiles("/srv/app"); // ["app/tasks/cleanup.ts"]
 * ```
 */
export function taskFiles(root: string): string[] {
  return [...scanTasks(join(root, "app", "tasks")).values()].map((path) => relative(root, path).split(sep).join("/"));
}

let table: TaskTable = new Map();
const running = new Map<string, Promise<unknown>>();

/**
 * Makes `tasks` the tasks {@link runTask} knows. Called by the plugin and by `whippet task run`.
 *
 * @example
 * ```ts
 * configureTasks(scanTasks(join(root, "app/tasks")));
 * ```
 */
export function configureTasks(tasks: TaskTable): void {
  table = tasks;
}

/**
 * The names of the known tasks, sorted.
 *
 * @example
 * ```ts
 * taskNames(); // ["cleanup", "db:migrate"]
 * ```
 */
export function taskNames(): string[] {
  return [...table.keys()].sort();
}

async function load(name: string): Promise<TaskDefinition> {
  const file = table.get(name);
  if (file === undefined) {
    const known = taskNames();
    throw new Error(
      `whippet: task ${JSON.stringify(name)} does not exist. ` +
        (known.length === 0 ? "Add app/tasks/<name>.ts." : `Known tasks: ${known.join(", ")}.`),
    );
  }
  const module: unknown = await import(pathToFileURL(file).href);
  const task: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  if (typeof task !== "object" || task === null || typeof Reflect.get(task, "run") !== "function") {
    throw new TypeError(`whippet: ${file} must export default defineTask({ run }).`);
  }
  // Checked: an object with a `run` function, as defineTask returns.
  return task as TaskDefinition;
}

/**
 * Options of {@link runTask}.
 *
 * @example
 * ```ts
 * const options: RunTaskOptions = { payload: { days: 30 } };
 * ```
 */
export interface RunTaskOptions {
  readonly payload?: unknown;
  readonly scheduledTime?: Date;
}

/**
 * Runs a task now and resolves its result. Throws when the task does not exist or is already running in this
 * process: a task never runs twice at the same time.
 *
 * @example
 * ```ts
 * import { runTask } from "whippet-lang/app";
 *
 * const result = await runTask("cleanup", { payload: { days: 30 } });
 * ```
 */
export async function runTask(name: string, options: RunTaskOptions = {}): Promise<unknown> {
  if (running.has(name)) throw new Error(`whippet: task ${JSON.stringify(name)} is already running.`);
  const run = (async () => {
    const task = await load(name);
    return task.run({
      name,
      payload: options.payload ?? {},
      ...(options.scheduledTime === undefined ? {} : { scheduledTime: options.scheduledTime }),
      storage: storage(),
      config: runtimeConfig(),
      log: logger().child({ task: name }),
    });
  })();
  running.set(name, run);
  try {
    return await run;
  } finally {
    running.delete(name);
  }
}

/**
 * Whether a task is running in this process.
 *
 * @example
 * ```ts
 * if (!isTaskRunning("cleanup")) await runTask("cleanup");
 * ```
 */
export function isTaskRunning(name: string): boolean {
  return running.has(name);
}

/**
 * Resolves once every running task has finished (successfully or not). Used on shutdown.
 *
 * @example
 * ```ts
 * await settleTasks();
 * ```
 */
export async function settleTasks(): Promise<void> {
  await Promise.allSettled([...running.values()]);
}
