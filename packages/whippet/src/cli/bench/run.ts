/**
 * `whippet bench <url>` (decision 0770): an HTTP load test of a running app, with thresholds that fail CI.
 */
import { createInterface } from "node:readline/promises";
import type { CliIo } from "../../cli";
import { BENCH_USAGE, isLocalHost, parseBenchArgs } from "./args";
import { runLoad, type LoadProgress } from "./load";
import { benchReport, formatMs, formatReport } from "./report";

/** Above this many connections Bun's fetch keeps only some of them alive (its idle pool holds 64). */
const KEEP_ALIVE_POOL = 64;

/**
 * The terminal around a run, replaced in tests.
 *
 * @example
 * ```ts
 * const terminal: BenchTerminal = { interactive: false, progress: null, confirm: async () => false };
 * ```
 */
export interface BenchTerminal {
  /** Whether a person can answer a question (stdin and stdout are terminals). */
  readonly interactive: boolean;
  /** Writes a progress line in place, or `null` when stderr is not a terminal. */
  readonly progress: ((line: string) => void) | null;
  /** Asks a yes-or-no question. */
  readonly confirm: (question: string) => Promise<boolean>;
}

/** The streams {@link processTerminal} reads: those of this process, or stand-ins in tests. */
export interface TerminalStreams {
  readonly stdin: NodeJS.ReadableStream & { readonly isTTY?: boolean };
  readonly stdout: NodeJS.WritableStream & { readonly isTTY?: boolean };
  readonly stderr: NodeJS.WritableStream & { readonly isTTY?: boolean };
}

/**
 * The terminal of this process, or of the streams given.
 *
 * @example
 * ```ts
 * await runBenchCommand(args, io, processTerminal());
 * ```
 */
export function processTerminal(streams: TerminalStreams = process): BenchTerminal {
  const { stdin, stdout, stderr } = streams;
  return {
    interactive: stdin.isTTY === true && stdout.isTTY === true,
    progress:
      stderr.isTTY === true
        ? (line) => {
            stderr.write(`\r\x1b[2K${line}`);
          }
        : null,
    confirm: async (question) => {
      const prompt = createInterface({ input: stdin, output: stdout });
      try {
        return /^y(es)?$/i.test((await prompt.question(`${question} [y/N] `)).trim());
      } finally {
        prompt.close();
      }
    },
  };
}

function usage(io: CliIo, message: string): number {
  io.stderr(`whippet bench: ${message}\n\n${BENCH_USAGE}`);
  return 2;
}

function progressLine(progress: LoadProgress): string {
  const seconds = (progress.elapsed / 1000).toFixed(0);
  if (progress.phase === "warmup") return `whippet bench: warming up, ${seconds} s`;
  const failed = progress.failures === 0 ? "" : `, ${String(progress.failures)} failed`;
  return `whippet bench: ${seconds} s, ${progress.done.toLocaleString("en-US")} requests${failed}`;
}

/**
 * Runs `whippet bench <url> [options]` and returns the exit code: 0 when every threshold passed, 1 when one failed
 * or no request got a response, 2 for a usage error or a remote target without `--yes`.
 *
 * @example
 * ```ts
 * const code = await runBenchCommand(["http://localhost:3000/", "--max-p99", "200ms"], io);
 * ```
 */
export async function runBenchCommand(
  args: readonly string[],
  io: CliIo,
  terminal: BenchTerminal = processTerminal(),
): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    io.stdout(BENCH_USAGE);
    return 0;
  }
  const options = parseBenchArgs(args, io.cwd);
  if (typeof options === "string") return usage(io, options);
  const remote = [...new Set(options.targets.filter((url) => !isLocalHost(url.hostname)).map((url) => url.host))];
  if (remote.length > 0) {
    const hosts = remote.join(", ");
    io.stderr(`whippet bench: ${hosts} is not this machine: load only servers you run or may test.`);
    if (!options.yes) {
      if (!terminal.interactive) {
        io.stderr(`whippet bench: add --yes to load ${hosts} from a script.`);
        return 2;
      }
      if (!(await terminal.confirm(`Send load to ${hosts}?`))) {
        io.stderr("whippet bench: stopped, nothing was sent.");
        return 1;
      }
    }
  }
  if (options.concurrency > KEEP_ALIVE_POOL) {
    io.stderr(
      `whippet bench: above ${String(KEEP_ALIVE_POOL)} connections Bun keeps only some of them alive, so some ` +
        "requests open a new connection. Run several bench processes for more.",
    );
  }
  const progress = options.json ? null : terminal.progress;
  if (!options.json) {
    const length =
      options.requests === undefined
        ? formatMs(options.duration)
        : `${options.requests.toLocaleString("en-US")} requests`;
    const first = options.targets[0]?.href ?? "";
    const where = options.targets.length === 1 ? first : `${String(options.targets.length)} URLs from ${first}`;
    const warmup = options.warmup === 0 ? "no warm-up" : `${formatMs(options.warmup)} of warm-up`;
    const load =
      options.rate === undefined
        ? `with ${String(options.concurrency)} connections`
        : `at ${options.rate.toLocaleString("en-US")} requests per second, at most ` +
          `${String(options.concurrency)} in flight`;
    io.stdout(`whippet bench: ${options.method} ${where}, ${length} ${load} after ${warmup}.`);
  }
  const result = await runLoad(
    options,
    progress === null
      ? undefined
      : (step) => {
          progress(progressLine(step));
        },
  );
  progress?.("");
  const report = benchReport(options, result);
  const { table, summary, problems, notes } = formatReport(report);
  if (options.json) io.stdout(JSON.stringify(report, null, 2));
  else {
    io.stdout(table);
    io.stdout(summary);
  }
  // Notes say how well the schedule of --rate was kept; they do not fail the run.
  for (const line of [...notes, ...problems]) io.stderr(line);
  return report.passed ? 0 : 1;
}
