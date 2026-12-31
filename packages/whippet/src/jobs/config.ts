/**
 * The `jobs` config option (decision 0575): which backend holds the queue and how many workers the app process
 * runs. Starting the app imports `app/jobs`, `app/listeners` and `app/notifications`, so every job, listener and
 * notification is registered before the first job is leased.
 */
import { existsSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseDuration, type DurationString } from "../session/duration";
import { scanTasks } from "../tasks/task";
import type { QueueBackend } from "./backend";
import { checkQueueName } from "./define";
import { memoryBackend } from "./memory";
import { redisBackend } from "./redis";
import { sqliteBackend } from "./sqlite";
import { jobsState } from "./state";
import { startWorkers, type Workers } from "./worker";

/**
 * The object form of the `jobs` option.
 *
 * @example
 * ```ts
 * const jobs: JobsOptions = { backend: "sqlite", workers: 4, queues: ["default", "mail"] };
 * ```
 */
export interface JobsOptions {
  /**
   * Where the queue lives: `"memory"` (lost on restart), `"sqlite"` (one machine, durable) or `"redis"` (several
   * machines), or a backend object. Default: `"sqlite"` in production, `"memory"` otherwise.
   */
  readonly backend?: "memory" | "sqlite" | "redis" | QueueBackend;
  /** The SQLite file, relative to the project root. Default `"data/whippet.sqlite"`. */
  readonly path?: string;
  /** The Redis server. Default `REDIS_URL`. */
  readonly url?: string;
  /** Workers in the app process; `0` leaves the work to `whippet jobs work`. Default 2. */
  readonly workers?: number;
  /** Queues the workers serve. Default: every queue a job names. */
  readonly queues?: readonly string[];
  /** Longest pause between looks at an empty queue. Default 1 second. */
  readonly pollInterval?: number | DurationString;
}

/**
 * The `jobs` option: `true` for the defaults, an object to change them, `false` to run no workers in the app.
 *
 * @example
 * ```ts
 * const jobs: JobsOption = { workers: 2 };
 * ```
 */
export type JobsOption = boolean | JobsOptions;

/** The default SQLite file of the queue and the notifications table. */
export const DEFAULT_DATABASE = "data/whippet.sqlite";

/** The folders imported at startup. */
export const JOB_FOLDERS = ["app/jobs", "app/listeners", "app/notifications"] as const;

/**
 * The jobs of a running app.
 *
 * @example
 * ```ts
 * const jobs = setupJobs(true, { root, production: false });
 * jobs.start();
 * ```
 */
export interface JobsSetup {
  readonly backend: QueueBackend;
  /** Starts the app's workers, if it has any. */
  start(): void;
  /** Stops the workers after their jobs in progress, then closes the backend. */
  stop(): Promise<void>;
}

/**
 * A backend made on first use (decision 0631). The default SQLite file is opened only when the app enqueues,
 * lists or works a job, so an app that never uses jobs neither creates `data/whippet.sqlite` nor keeps it open.
 */
function lazyBackend(name: string, make: () => QueueBackend): QueueBackend {
  let made: QueueBackend | null = null;
  const backend = (): QueueBackend => (made ??= make());
  return {
    name,
    add: (job, now) => backend().add(job, now),
    reserve: (queues, now, lease, worker) => backend().reserve(queues, now, lease, worker),
    complete: (id, worker) => backend().complete(id, worker),
    release: (id, worker, runAt, error) => backend().release(id, worker, runAt, error),
    fail: (id, worker, error, now) => backend().fail(id, worker, error, now),
    list: (state, limit) => backend().list(state, limit),
    counts: () => backend().counts(),
    nextRunAt: (queues) => backend().nextRunAt(queues),
    retryFailed: (id, now) => backend().retryFailed(id, now),
    flushFailed: (id) => backend().flushFailed(id),
    close: () => made?.close() ?? Promise.resolve(),
  };
}

function backendOf(options: JobsOptions, root: string, production: boolean): QueueBackend {
  // Widened to string: a config written in JavaScript may hold any value.
  const backend: string | QueueBackend = options.backend ?? (production ? "sqlite" : "memory");
  if (typeof backend === "object") return backend;
  if (backend === "memory") return memoryBackend();
  if (backend === "sqlite") {
    const path = options.path ?? DEFAULT_DATABASE;
    return lazyBackend("sqlite", () => sqliteBackend({ path: path === ":memory:" ? path : resolve(root, path) }));
  }
  if (backend === "redis") return redisBackend(options.url === undefined ? {} : { url: options.url });
  throw new TypeError(
    `whippet: jobs.backend: ${JSON.stringify(backend)} is not a backend. Use "memory", "sqlite" or "redis".`,
  );
}

async function importAll(root: string): Promise<void> {
  const { loadListener } = await import("../events/listeners");
  for (const folder of JOB_FOLDERS) {
    for (const [name, file] of scanTasks(resolve(root, folder))) {
      const module: unknown = await import(pathToFileURL(file).href);
      // Listener files register under their name; job and notification files register as they are defined.
      if (folder === "app/listeners") loadListener(name, file, module);
    }
  }
}

/**
 * Applies the `jobs` option: opens the backend, makes it the process's queue, and starts importing the app's
 * job, listener and notification files. Throws `whippet: jobs...` errors for bad values.
 *
 * @example
 * ```ts
 * const jobs = setupJobs({ backend: "sqlite", workers: 2 }, { root: process.cwd(), production: true });
 * ```
 */
export function setupJobs(
  option: JobsOption | undefined,
  context: { readonly root: string; readonly production: boolean },
): JobsSetup {
  const options = typeof option === "object" ? option : {};
  const workers = option === false ? 0 : (options.workers ?? 2);
  if (!Number.isSafeInteger(workers) || workers < 0 || workers > 64) {
    throw new TypeError("whippet: jobs.workers: must be a whole number from 0 to 64. Use 0 to run none here.");
  }
  for (const queue of options.queues ?? []) checkQueueName(queue, "whippet: jobs.queues");
  const pollInterval = parseDuration(options.pollInterval ?? 1, "jobs.pollInterval") * 1000;
  const backend = backendOf(options, context.root, context.production);
  const state = jobsState();
  state.backend = backend;
  state.loading = importAll(context.root).catch((error: unknown) => {
    console.error("[whippet] jobs: loading app/jobs, app/listeners or app/notifications failed:", error);
  });
  // Workers start only for apps that use jobs: the option, or one of the folders.
  const used = option !== undefined || JOB_FOLDERS.some((folder) => existsSync(resolve(context.root, folder)));
  let running: Workers | null = null;
  return {
    backend,
    start() {
      // A built-in job (the email queue) counts as use too.
      if (running !== null || workers === 0 || (!used && state.jobs.size === 0)) return;
      running = startWorkers({
        concurrency: workers,
        pollInterval,
        ...(options.queues === undefined ? {} : { queues: options.queues }),
      });
    },
    async stop() {
      const current = running;
      running = null;
      await current?.stop();
      await backend.close();
      if (state.backend === backend) state.backend = memoryBackend();
    },
  };
}

/**
 * The job, listener and notification files of a project, relative to its root, for `whippet build` to bundle.
 *
 * @example
 * ```ts
 * jobFiles("/srv/app"); // ["app/jobs/welcome-email.ts", "app/listeners/send-welcome.ts"]
 * ```
 */
export function jobFiles(root: string): string[] {
  return JOB_FOLDERS.flatMap((folder) =>
    [...scanTasks(resolve(root, folder)).values()].map((path) => relative(root, path).split(sep).join("/")),
  );
}
