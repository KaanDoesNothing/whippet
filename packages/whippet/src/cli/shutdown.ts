/**
 * Graceful shutdown for `whippet start`, `bun dist/server.js` and the executable of `whippet build --compile`
 * (decision 0304): on SIGTERM or SIGINT the server stops accepting connections, lets the requests in flight
 * finish, and closes whatever is still open once a timeout has passed, so a deploy or `docker stop` does not cut
 * a response in half and a stuck request cannot hold the process forever.
 */
import type { AnyElysia } from "elysia";
import { settleJobs } from "../jobs/worker";
import { markDraining } from "../server/readiness";
import { settleTasks } from "../tasks/task";

/** The environment variable that sets the shutdown timeout in milliseconds. */
export const SHUTDOWN_TIMEOUT_ENV = "WHIPPET_SHUTDOWN_TIMEOUT";

/**
 * Default time in milliseconds that requests in flight get to finish: below the 10 seconds `docker stop` waits
 * before it kills the process, so the server closes its connections itself.
 */
export const DEFAULT_SHUTDOWN_TIMEOUT = 8000;

/**
 * The shutdown timeout from the environment: a whole number of milliseconds, else the default.
 *
 * @example
 * ```ts
 * shutdownTimeout({ WHIPPET_SHUTDOWN_TIMEOUT: "2000" }); // 2000
 * shutdownTimeout({}); // 8000
 * ```
 */
export function shutdownTimeout(env: Readonly<Record<string, string | undefined>>): number {
  const value = env[SHUTDOWN_TIMEOUT_ENV];
  if (value === undefined || value === "") return DEFAULT_SHUTDOWN_TIMEOUT;
  if (!/^\d+$/.test(value)) throw new RangeError(`${SHUTDOWN_TIMEOUT_ENV} must be milliseconds, not ${value}.`);
  return Number(value);
}

/**
 * Stops `app` gracefully: no new connections, requests in flight finish, and after `timeout` ms the remaining
 * connections (slow requests, open streams) are closed. Resolves `true` when everything finished in time.
 * Does nothing for an app that is not listening.
 *
 * @example
 * ```ts
 * const finished = await stopGracefully(app, 8000);
 * ```
 */
export async function stopGracefully(app: AnyElysia, timeout: number): Promise<boolean> {
  const server = app.server;
  if (server === null) return true;
  // Readiness fails from now on, on the connections still open (decision 0709).
  markDraining();
  // Elysia's stop waits for Bun's `server.stop(false)`, which resolves once every connection is closed, and then
  // runs the app's `onStop` hooks without awaiting them; running tasks (decision 0418) get the same timeout.
  const stopping = app.stop(false);
  // Workers finish the jobs in progress (decision 0574) within the same timeout.
  const settled = stopping.then(() => Promise.all([settleTasks(), settleJobs()]));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((done) => {
    timer = setTimeout(() => {
      done(false);
    }, timeout);
  });
  const finished = await Promise.race([settled.then(() => true as const), late]);
  clearTimeout(timer);
  if (!finished) {
    // Closing the rest also settles the pending stop, so the `onStop` hooks still run.
    await server.stop(true);
    await stopping;
  }
  // The server is closed; a process that goes on (tests, the supervisor's own checks) starts out ready again.
  markDraining(false);
  return finished;
}

/**
 * Stops `app` gracefully on the first SIGTERM or SIGINT and then exits; a second signal exits at once. Returns a
 * function that removes the handlers. `exit` is replaceable for tests.
 *
 * @example
 * ```ts
 * app.listen(3000);
 * stopOnSignal(app, shutdownTimeout(process.env));
 * ```
 */
export function stopOnSignal(
  app: AnyElysia,
  timeout: number,
  exit: (code: number) => void = (code) => process.exit(code),
  log: (text: string) => void = console.log,
): () => void {
  let stopping = false;
  const onSignal = (signal: NodeJS.Signals): void => {
    if (stopping) {
      exit(1);
      return;
    }
    stopping = true;
    log(`whippet start: ${signal} received, finishing requests in flight (up to ${String(timeout)} ms)`);
    void stopGracefully(app, timeout).then(
      (finished) => {
        log(
          finished ? "whippet start: stopped" : "whippet start: stopped, closing requests that did not finish in time",
        );
        exit(0);
      },
      (error: unknown) => {
        console.error(error);
        exit(1);
      },
    );
  };
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);
  return () => {
    process.off("SIGTERM", onSignal);
    process.off("SIGINT", onSignal);
  };
}
