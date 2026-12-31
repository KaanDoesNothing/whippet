/**
 * `whippet jobs work|list|failed|retry|flush` (decision 0575): runs workers in their own process, and shows or
 * fixes the queue, without starting the server. The queue must be one other processes share (SQLite or Redis);
 * a memory queue lives only inside the server.
 */
import { resolve } from "node:path";
import type { CliIo } from "../cli";
import { loadConfig } from "../config";
import { createEngine } from "../engine";
import type { JobRecord } from "../jobs/backend";
import { jobsNow } from "../jobs/enqueue";
import { jobsState } from "../jobs/state";
import { startWorkers } from "../jobs/worker";
import { parseServeArgs } from "./commands";

const USAGE =
  "Usage: whippet jobs work [--workers <n>] [--queue <a,b>] [--root <dir>]\n" +
  "       whippet jobs list|failed [--root <dir>]\n" +
  "       whippet jobs retry|flush <id>|--all [--root <dir>]";

function usage(io: CliIo, message: string): number {
  io.stderr(`whippet jobs: ${message}\n\n${USAGE}`);
  return 2;
}

/** Removes `--name value` from `args` and answers the value, `undefined` when absent, `null` when it has none. */
function take(args: string[], name: string): string | null | undefined {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  const value = args[at + 1];
  args.splice(at, 2);
  return value === undefined || value.startsWith("-") ? null : value;
}

function line(job: JobRecord): string {
  const when = job.state === "failed" ? new Date(job.failedAt ?? 0) : new Date(job.runAt);
  const error = job.error === null ? "" : `  ${job.error}`;
  return `${job.id}  ${job.name}  ${job.queue}  ${String(job.attempts)}/${String(job.maxAttempts)}  ${when.toISOString()}${error}`;
}

/** Resolves on the first SIGTERM or SIGINT. */
function signalled(): Promise<string> {
  return new Promise((done) => {
    const on = (signal: string): void => {
      process.off("SIGTERM", on);
      process.off("SIGINT", on);
      done(signal);
    };
    process.on("SIGTERM", on);
    process.on("SIGINT", on);
  });
}

/**
 * Runs `whippet jobs ...` and returns the exit code: 0 on success, 1 when the queue is not shared or the job is
 * unknown, 2 for a usage problem. `stop` ends `work` (default: SIGTERM or SIGINT), after the jobs in progress.
 *
 * @example
 * ```ts
 * const code = await runJobsCommand(["retry", "--all"], io);
 * ```
 */
export async function runJobsCommand(
  args: readonly string[],
  io: CliIo,
  stop: () => Promise<unknown> = signalled,
): Promise<number> {
  const [action, ...given] = args;
  const rest = [...given];
  if (!["work", "list", "failed", "retry", "flush"].includes(action ?? "")) {
    return usage(io, `unknown action ${action ?? "(none)"}.`);
  }
  let target: string | null = null;
  let workers = 2;
  let queues: string[] | undefined;
  if (action === "retry" || action === "flush") {
    const all = rest.indexOf("--all");
    if (all >= 0) rest.splice(all, 1);
    else {
      const id = rest.shift();
      if (id === undefined || id.startsWith("-")) return usage(io, "name a job id, or --all.");
      target = id;
    }
  }
  if (action === "work") {
    const count = take(rest, "--workers");
    if (count === null || (count !== undefined && !/^[1-9]\d?$/.test(count))) {
      return usage(io, "--workers needs a number from 1 to 99.");
    }
    if (count !== undefined) workers = Number(count);
    const queue = take(rest, "--queue");
    if (queue === null) return usage(io, "--queue needs queue names, such as mail,default.");
    if (queue !== undefined) queues = queue.split(",").filter((name) => name !== "");
  }
  const parsed = parseServeArgs(rest, io.cwd, false);
  if (typeof parsed === "string") return usage(io, parsed);
  // Jobs may import templates, as pages do.
  await import("../register");
  const config = await loadConfig(parsed.root);
  const root = resolve(parsed.root, config.root ?? ".");
  const engine = createEngine(config, { root, buildId: () => "jobs" });
  try {
    const state = jobsState();
    const { backend } = state;
    if (backend.name === "memory") {
      io.stderr(
        'whippet jobs: the queue is in memory, inside the server. Set jobs: { backend: "sqlite" } (or "redis") ' +
          "in whippet.config.ts, or run with NODE_ENV=production, to share it.",
      );
      return 1;
    }
    if (action === "work") {
      await state.loading;
      const running = startWorkers({ concurrency: workers, ...(queues === undefined ? {} : { queues }) });
      io.stdout(`whippet jobs: ${String(workers)} workers on the ${backend.name} queue. Ctrl+C stops them.`);
      await stop();
      io.stdout("whippet jobs: finishing the jobs in progress.");
      await running.stop();
      return 0;
    }
    if (action === "list" || action === "failed") {
      const counts = await backend.counts();
      io.stdout(
        `whippet jobs: ${String(counts.waiting)} waiting, ${String(counts.running)} running, ${String(counts.failed)} failed.`,
      );
      const states = action === "failed" ? (["failed"] as const) : (["running", "waiting", "failed"] as const);
      for (const state of states) for (const job of await backend.list(state, 100)) io.stdout(line(job));
      return 0;
    }
    const count = action === "retry" ? await backend.retryFailed(target, jobsNow()) : await backend.flushFailed(target);
    if (target !== null && count === 0) {
      io.stderr(`whippet jobs: no failed job has the id ${target}. See whippet jobs failed.`);
      return 1;
    }
    io.stdout(`whippet jobs: ${action === "retry" ? "queued again" : "deleted"} ${String(count)} failed jobs.`);
    return 0;
  } finally {
    await engine.stop();
  }
}
