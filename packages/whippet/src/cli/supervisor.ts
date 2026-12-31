/**
 * Workers (decision 0700): `whippet start --workers <n|auto>`, `WHIPPET_WORKERS` for `bun dist/server.js` and the
 * executable. A supervisor process spawns N server processes that share the port through Bun's `reusePort`,
 * restarts one that crashes with a growing delay, replaces them one at a time on SIGHUP without refusing a
 * connection, and stops them all gracefully on SIGTERM and SIGINT.
 *
 * The supervisor talks to its workers over Bun's IPC channel rather than signals: on Windows a signal terminates a
 * process without running its handlers (decision 0304), and IPC works the same everywhere.
 */
import { supervisorRelay } from "../telemetry/relay";
import { availableParallelism } from "node:os";

/**
 * What `--workers` asks for: a number of processes, or `"auto"` for one per CPU core.
 *
 * @example
 * ```ts
 * const workers: WorkersOption = "auto";
 * ```
 */
export type WorkersOption = number | "auto";

/**
 * Reads `--workers` or `WHIPPET_WORKERS`: a whole number from 1 to 256, or `auto`. Returns a message otherwise.
 *
 * @example
 * ```ts
 * parseWorkers("4"); // 4
 * parseWorkers("auto"); // "auto"
 * parseWorkers("many"); // "--workers needs a number from 1 to 256, or auto."
 * ```
 */
export function parseWorkers(value: string | undefined): WorkersOption | string {
  if (value === "auto") return "auto";
  const count = Number(value);
  if (value === undefined || !/^\d+$/.test(value) || count < 1 || count > 256) {
    return "--workers needs a number from 1 to 256, or auto.";
  }
  return count;
}

/**
 * How many workers run on this platform, and what to say when it is fewer than asked. Sharing a port between
 * processes needs `SO_REUSEPORT`, which Bun sets only on Linux; elsewhere one worker runs.
 *
 * @example
 * ```ts
 * workerCount(4, "linux"); // { count: 4, note: null }
 * workerCount(4, "win32").count; // 1
 * ```
 */
export function workerCount(
  requested: WorkersOption,
  platform: NodeJS.Platform = process.platform,
  cores: number = availableParallelism(),
): { readonly count: number; readonly note: string | null } {
  const wanted = requested === "auto" ? Math.max(1, cores) : requested;
  if (wanted === 1 || platform === "linux") return { count: wanted, note: null };
  return {
    count: 1,
    note:
      `${String(wanted)} workers need the port to be shared (SO_REUSEPORT), which Bun supports only on Linux; ` +
      `running 1 worker on ${platform}. It is still restarted when it crashes.`,
  };
}

/**
 * Whether a new worker can listen on the port while the old one still does, so a restart refuses nothing. Linux
 * balances between them; on Windows the new one takes the port over. Elsewhere (macOS) the old one stops first.
 *
 * @example
 * ```ts
 * canOverlap("linux"); // true
 * ```
 */
export function canOverlap(platform: NodeJS.Platform = process.platform): boolean {
  return platform === "linux" || platform === "win32";
}

/** A message from a worker over IPC. */
export type WorkerMessage =
  { readonly type: "ready"; readonly url: string } | { readonly type: "error"; readonly message: string };

/** The part of a spawned process the supervisor uses; `Bun.spawn`'s subprocess has it. */
export interface WorkerProcess {
  readonly pid: number;
  readonly exited: Promise<number>;
  send(message: unknown): void;
  kill(signal?: number | NodeJS.Signals): void;
}

/**
 * Starts one worker process; replaceable for tests.
 *
 * @example
 * ```ts
 * const spawn: SpawnWorker = (env, onMessage) => Bun.spawn({ cmd, env, ipc: onMessage });
 * ```
 */
export type SpawnWorker = (env: Record<string, string>, onMessage: (message: unknown) => void) => WorkerProcess;

/**
 * Options of {@link supervise}.
 *
 * @example
 * ```ts
 * const options: SuperviseOptions = { cmd: ["bun", "dist/server.js"], cwd: root, workers: 4 };
 * ```
 */
export interface SuperviseOptions {
  /** The command of one worker: the server bundle under Bun, or the executable itself. */
  readonly cmd: readonly string[];
  readonly cwd: string;
  /** How many workers; check it with {@link workerCount} first. */
  readonly workers: number;
  /** Extra environment of every worker. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Graceful-shutdown timeout of a worker in ms (`WHIPPET_SHUTDOWN_TIMEOUT`). Defaults to 8000. */
  readonly timeout?: number;
  /** How long a new worker may take to listen, in ms. Defaults to 30 seconds. */
  readonly startTimeout?: number;
  readonly platform?: NodeJS.Platform;
  readonly log?: (text: string) => void;
  readonly spawn?: SpawnWorker;
  /** The first restart delay after a crash in ms, doubled per crash in a row up to 30 seconds. Defaults to 500. */
  readonly backoff?: number;
}

/**
 * A running group of workers.
 *
 * @example
 * ```ts
 * const group = supervise(options);
 * if (!(await group.ready)) process.exit(1);
 * ```
 */
export interface Supervisor {
  /** `true` once every worker listens; `false` when one could not start (the others are stopped then). */
  readonly ready: Promise<boolean>;
  /** Replaces the workers one at a time; resolves `false` when a new one could not start (the old one stays). */
  restart(): Promise<boolean>;
  /** Stops every worker gracefully. */
  stop(): Promise<void>;
  /** The process ids of the workers now. */
  pids(): number[];
}

/** The longest wait before restarting a worker that keeps crashing. */
export const MAX_BACKOFF = 30_000;
/** A worker that ran this long before it crashed is restarted after the first delay again. */
const STABLE_AFTER = 30_000;

interface Slot {
  current: WorkerProcess | null;
  startedAt: number;
  crashes: number;
  timer: ReturnType<typeof setTimeout> | null;
}

function defaultSpawn(cmd: readonly string[], cwd: string): SpawnWorker {
  return (env, onMessage) =>
    Bun.spawn({
      cmd: [...cmd],
      cwd,
      env,
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit",
      serialization: "json",
      ipc: (message) => {
        onMessage(message);
      },
    });
}

/**
 * Spawns `workers` server processes and keeps them running: a crashed worker is started again after a delay that
 * doubles per crash in a row (500 ms up to 30 s), `restart()` replaces them one at a time (a new one listens
 * before the old one stops where the platform allows it), and `stop()` stops them gracefully.
 *
 * @example
 * ```ts
 * const group = supervise({ cmd: [process.execPath, "dist/server.js"], cwd: root, workers: 4 });
 * await group.ready;
 * process.on("SIGHUP", () => void group.restart());
 * ```
 */
export function supervise(options: SuperviseOptions): Supervisor {
  const log =
    options.log ??
    ((text: string) => {
      console.log(text);
    });
  const spawn = options.spawn ?? defaultSpawn(options.cmd, options.cwd);
  const timeout = options.timeout ?? 8000;
  const startTimeout = options.startTimeout ?? 30_000;
  const backoff = options.backoff ?? 500;
  const platform = options.platform ?? process.platform;
  const overlap = canOverlap(platform);
  const slots: Slot[] = Array.from({ length: options.workers }, () => ({
    current: null,
    startedAt: 0,
    crashes: 0,
    timer: null,
  }));
  let stopping = false;
  // Read through a function: TypeScript would otherwise assume it cannot change across an `await`.
  const isStopping = (): boolean => stopping;
  let restarting: Promise<boolean> | null = null;
  // A metrics scrape reaches one worker; it asks here for every worker's metrics (decision 0727).
  const relay = supervisorRelay(() =>
    slots.flatMap((slot, index) => (slot.current === null ? [] : [{ index, target: slot.current }])),
  );

  const envFor = (index: number): Record<string, string> => {
    const env: Record<string, string> = {};
    for (const [name, value] of Object.entries({ ...process.env, ...options.env })) {
      if (value !== undefined) env[name] = value;
    }
    env.WHIPPET_SUPERVISED = "1";
    env.WHIPPET_WORKER_ID = String(index);
    env.WHIPPET_WORKERS = String(options.workers);
    // Linux balances between sockets that share the port. On Windows a new socket can join the port only when the
    // one listening there allowed it, so every worker allows it; a program listening without it still makes the
    // first start fail with EADDRINUSE.
    env.WHIPPET_REUSE_PORT = overlap ? "1" : "0";
    return env;
  };

  /** Starts a worker in `slot`; resolves it once it listens, or `null` when it failed first. */
  const start = (index: number): Promise<WorkerProcess | null> =>
    new Promise((done) => {
      let settled = false;
      const settle = (value: WorkerProcess | null): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        done(value);
      };
      const child = spawn(envFor(index), (message) => {
        if (typeof message !== "object" || message === null || relay.handle(child, message)) return;
        const type: unknown = Reflect.get(message, "type");
        if (type === "ready") settle(child);
        if (type === "error") {
          log(`whippet start: worker ${String(index)} could not start: ${String(Reflect.get(message, "message"))}`);
          settle(null);
        }
      });
      const timer = setTimeout(() => {
        log(`whippet start: worker ${String(index)} did not listen within ${String(startTimeout)} ms.`);
        child.kill();
        settle(null);
      }, startTimeout);
      void child.exited.then(() => {
        settle(null);
      });
    });

  /** Stops one worker gracefully, killing it after the shutdown timeout and two seconds more. */
  const retire = async (child: WorkerProcess): Promise<void> => {
    try {
      child.send({ type: "stop" });
    } catch {
      // The channel is already closed: the process is exiting.
    }
    const late = setTimeout(() => {
      child.kill("SIGKILL");
    }, timeout + 2000);
    await child.exited;
    clearTimeout(late);
  };

  /** Watches a running worker and restarts it when it exits by itself. */
  const watch = (index: number, slot: Slot, child: WorkerProcess): void => {
    void child.exited.then((code) => {
      if (stopping || slot.current !== child) return;
      slot.current = null;
      slot.crashes = Date.now() - slot.startedAt >= STABLE_AFTER ? 1 : slot.crashes + 1;
      const delay = Math.min(MAX_BACKOFF, backoff * 2 ** (slot.crashes - 1));
      log(`whippet start: worker ${String(index)} exited with ${String(code)}; restarting in ${String(delay)} ms.`);
      slot.timer = setTimeout(() => {
        slot.timer = null;
        void revive(index, slot);
      }, delay);
    });
  };

  const place = (index: number, slot: Slot, child: WorkerProcess): void => {
    slot.current = child;
    slot.startedAt = Date.now();
    watch(index, slot, child);
  };

  const revive = async (index: number, slot: Slot): Promise<void> => {
    if (stopping) return;
    const child = await start(index);
    if (isStopping()) {
      if (child !== null) await retire(child);
      return;
    }
    if (child !== null) {
      place(index, slot, child);
      return;
    }
    // It failed before listening: count it as one more crash and try again later.
    slot.crashes += 1;
    const delay = Math.min(MAX_BACKOFF, backoff * 2 ** (slot.crashes - 1));
    slot.timer = setTimeout(() => {
      slot.timer = null;
      void revive(index, slot);
    }, delay);
  };

  const ready = (async () => {
    const started = await Promise.all(slots.map((_, index) => start(index)));
    if (started.some((child) => child === null) || isStopping()) {
      stopping = true;
      await Promise.all(started.flatMap((child) => (child === null ? [] : [retire(child)])));
      return false;
    }
    started.forEach((child, index) => {
      const slot = slots[index];
      if (child !== null && slot !== undefined) place(index, slot, child);
    });
    log(`whippet start: ${String(slots.length)} worker${slots.length === 1 ? "" : "s"} running.`);
    return true;
  })();

  const rollOne = async (index: number, slot: Slot): Promise<boolean> => {
    const old = slot.current;
    if (!overlap && old !== null) {
      // The port cannot be shared: the old worker goes first, and a short gap cannot be avoided.
      slot.current = null;
      await retire(old);
    }
    const fresh = await start(index);
    if (fresh === null) {
      log(`whippet start: the new worker ${String(index)} could not start; the running one stays.`);
      if (!overlap && old !== null) await revive(index, slot);
      return false;
    }
    place(index, slot, fresh);
    slot.crashes = 0;
    if (overlap && old !== null) await retire(old);
    return true;
  };

  return {
    ready,
    restart() {
      restarting ??= (async () => {
        try {
          if (!(await ready)) return false;
          log("whippet start: restarting workers one at a time.");
          for (const [index, slot] of slots.entries()) {
            if (stopping) return false;
            if (!(await rollOne(index, slot))) return false;
          }
          log("whippet start: every worker restarted.");
          return true;
        } finally {
          restarting = null;
        }
      })();
      return restarting;
    },
    async stop() {
      stopping = true;
      await ready;
      await restarting;
      await Promise.all(
        slots.map(async (slot) => {
          if (slot.timer !== null) clearTimeout(slot.timer);
          const child = slot.current;
          slot.current = null;
          if (child !== null) await retire(child);
        }),
      );
    },
    pids: () => slots.flatMap((slot) => (slot.current === null ? [] : [slot.current.pid])),
  };
}
