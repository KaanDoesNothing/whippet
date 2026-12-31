/**
 * Running a group of workers from the command line (decision 0700): `whippet start --workers <n|auto>`,
 * `WHIPPET_WORKERS` for `bun dist/server.js` and the executable, and the worker side of the IPC protocol.
 */
import type { AnyElysia } from "elysia";
import { setMetricsRelay } from "../telemetry/endpoint";
import { workerRelay } from "../telemetry/relay";
import { stopGracefully } from "./shutdown";
import { parseWorkers, supervise, workerCount, type SpawnWorker, type WorkersOption } from "./supervisor";

/**
 * Options of {@link runWorkers}.
 *
 * @example
 * ```ts
 * const options: RunWorkersOptions = { cmd: ["bun", "dist/server.js"], cwd: root, requested: 4, log: console.log };
 * ```
 */
export interface RunWorkersOptions {
  readonly cmd: readonly string[];
  readonly cwd: string;
  readonly requested: WorkersOption;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly timeout?: number;
  readonly log: (text: string) => void;
  readonly error: (text: string) => void;
  /** Resolves when the group should stop; defaults to the first SIGTERM or SIGINT. */
  readonly until?: () => Promise<void>;
  readonly platform?: NodeJS.Platform;
  readonly spawn?: SpawnWorker;
}

/**
 * Resolves on the first SIGTERM or SIGINT; a second one exits at once with 1 until `dispose` removes the handlers.
 *
 * @example
 * ```ts
 * const signal = firstSignal();
 * await signal.received;
 * signal.dispose();
 * ```
 */
export function firstSignal(exit: (code: number) => void = (code) => process.exit(code)): {
  readonly received: Promise<void>;
  dispose(): void;
} {
  let seen = false;
  let done: () => void = () => undefined;
  const received = new Promise<void>((resolve) => {
    done = resolve;
  });
  const onSignal = (): void => {
    if (seen) exit(1);
    seen = true;
    done();
  };
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);
  return {
    received,
    dispose() {
      process.off("SIGTERM", onSignal);
      process.off("SIGINT", onSignal);
    },
  };
}

/**
 * Supervises workers until the first SIGTERM or SIGINT (or `until`), then stops them gracefully. SIGHUP restarts
 * them one at a time where the platform has it. Resolves the exit code: 0, or 1 when a worker could not start.
 *
 * @example
 * ```ts
 * process.exitCode = await runWorkers({ cmd, cwd: root, requested: "auto", log: console.log, error: console.error });
 * ```
 */
export async function runWorkers(options: RunWorkersOptions): Promise<number> {
  const platform = options.platform ?? process.platform;
  const plan = workerCount(options.requested, platform);
  if (plan.note !== null) options.log(`whippet start: ${plan.note}`);
  const group = supervise({
    cmd: options.cmd,
    cwd: options.cwd,
    workers: plan.count,
    platform,
    log: options.log,
    ...(options.env === undefined ? {} : { env: options.env }),
    ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
    ...(options.spawn === undefined ? {} : { spawn: options.spawn }),
  });
  const until = options.until;
  const signal = until === undefined ? firstSignal() : null;
  const stopped: Promise<void> = signal === null ? (until?.() ?? Promise.resolve()) : signal.received;
  if (!(await Promise.race([group.ready, stopped.then(() => true)]))) {
    signal?.dispose();
    options.error("whippet start: a worker could not start, so none runs. Its output above says why.");
    return 1;
  }
  const onHangUp = (): void => {
    void group.restart();
  };
  // Windows has no SIGHUP to send; a restart there is a new deploy (decision 0700).
  if (platform !== "win32") process.on("SIGHUP", onHangUp);
  await stopped;
  process.off("SIGHUP", onHangUp);
  options.log("whippet start: stopping workers, finishing requests in flight");
  await group.stop();
  signal?.dispose();
  options.log("whippet start: stopped");
  return 0;
}

/**
 * The `--workers` value in `args`, else `WHIPPET_WORKERS`, else `undefined`. A message for a bad value.
 *
 * @example
 * ```ts
 * requestedWorkers(["--workers", "4"], {}); // 4
 * requestedWorkers([], { WHIPPET_WORKERS: "auto" }); // "auto"
 * ```
 */
export function requestedWorkers(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): WorkersOption | string | undefined {
  const at = args.indexOf("--workers");
  if (at >= 0) return parseWorkers(args[at + 1]);
  const value = env.WHIPPET_WORKERS;
  return value === undefined || value === "" ? undefined : parseWorkers(value);
}

/**
 * The worker side (decision 0700): reports to the supervisor once listening, stops gracefully when asked or when
 * the supervisor goes away, and leaves Ctrl+C to the supervisor, which stops every worker in order.
 *
 * @example
 * ```ts
 * app.listen({ port, reusePort: true });
 * serveAsWorker(app, 8000);
 * ```
 */
export function serveAsWorker(
  app: AnyElysia,
  timeout: number,
  exit: (code: number) => void = (code) => process.exit(code),
  host: WorkerHost = process,
): void {
  let stopping: Promise<void> | null = null;
  const stop = (): Promise<void> =>
    (stopping ??= stopGracefully(app, timeout).then(
      () => {
        exit(0);
      },
      (error: unknown) => {
        console.error(error);
        exit(1);
      },
    ));
  // With several workers, a metrics scrape gathers every worker's metrics through the supervisor (decision 0727).
  const relay =
    Number(Bun.env.WHIPPET_WORKERS ?? "1") > 1 && host.send !== undefined
      ? workerRelay({ send: (message) => host.send?.(message) })
      : null;
  setMetricsRelay(relay === null ? null : relay.ask);
  host.on("message", (message) => {
    if (relay?.handle(message) === true) return;
    if (typeof message === "object" && message !== null && Reflect.get(message, "type") === "stop") void stop();
  });
  host.on("disconnect", () => void stop());
  host.on("SIGTERM", () => void stop());
  // The terminal sends Ctrl+C to every process of the group; the supervisor answers it for all workers.
  host.on("SIGINT", () => undefined);
  host.send?.({ type: "ready", url: app.server?.url.href ?? "" });
}

/**
 * Where a worker hears its supervisor: the process itself, or a stand-in in tests.
 *
 * @example
 * ```ts
 * const host: WorkerHost = process;
 * ```
 */
export interface WorkerHost {
  on(event: "message" | "disconnect" | "SIGTERM" | "SIGINT", listener: (message: unknown) => void): unknown;
  send?(message: unknown): unknown;
}

/**
 * Tells the supervisor that this worker could not listen, then exits with 1.
 *
 * @example
 * ```ts
 * reportStartFailure(error);
 * ```
 */
export function reportStartFailure(
  error: unknown,
  exit: (code: number) => void = (code) => process.exit(code),
  host: Pick<WorkerHost, "send"> = process,
): void {
  const message = error instanceof Error ? error.message : String(error);
  host.send?.({ type: "error", message });
  console.error(error);
  exit(1);
}
