/**
 * The results of `whippet bench` as JSON and as a table, and the threshold checks that make it a CI gate.
 */
import type { BenchOptions, BenchThreshold } from "./args";
import type { LoadResult } from "./load";

/** One threshold after the run. */
export interface ThresholdResult {
  readonly name: BenchThreshold["name"];
  readonly flag: string;
  readonly limit: number;
  readonly actual: number;
  readonly passed: boolean;
}

/**
 * The JSON that `whippet bench --json` prints. Times are milliseconds, rates are per second.
 *
 * @example
 * ```ts
 * const report = benchReport(options, result);
 * if (!report.passed) process.exitCode = 1;
 * ```
 */
export interface BenchReport {
  readonly url: string;
  readonly method: string;
  readonly concurrency: number;
  readonly warmup: number;
  readonly elapsed: number;
  readonly requests: number;
  readonly responses: number;
  /** Requests without a response plus responses with a 4xx or 5xx status. */
  readonly errors: number;
  readonly requestsPerSecond: number;
  readonly bytes: number;
  readonly bytesPerSecond: number;
  readonly latency: {
    readonly min: number;
    readonly avg: number;
    readonly p50: number;
    readonly p90: number;
    readonly p99: number;
    readonly max: number;
  };
  /** Responses by status code. */
  readonly status: Readonly<Record<string, number>>;
  /** Requests without a response, by kind. */
  readonly failures: Readonly<Record<string, number>>;
  /** Always false: each connection waits for its response, so latency under overload is not corrected. */
  readonly coordinatedOmissionCorrected: false;
  readonly thresholds: readonly ThresholdResult[];
  readonly passed: boolean;
}

const round = (value: number, digits = 3): number => Number(value.toFixed(digits));

function actualOf(threshold: BenchThreshold, report: Omit<BenchReport, "thresholds" | "passed">): number {
  if (threshold.name === "errors") return report.errors;
  if (threshold.name === "rps") return report.requestsPerSecond;
  return report.latency[threshold.name];
}

/**
 * Turns a run into its report, with each threshold checked.
 *
 * @example
 * ```ts
 * benchReport(options, await runLoad(options)).latency.p99;
 * ```
 */
export function benchReport(options: BenchOptions, result: LoadResult): BenchReport {
  const seconds = result.elapsed / 1000;
  const requests = result.responses + result.failures;
  let rejected = 0;
  for (const [status, count] of result.statuses) if (status >= 400) rejected += count;
  const { latency } = result;
  const base = {
    url: options.targets.length === 1 ? (options.targets[0]?.href ?? "") : (options.targets[0]?.origin ?? ""),
    method: options.method,
    concurrency: options.concurrency,
    warmup: options.warmup,
    elapsed: round(result.elapsed),
    requests,
    responses: result.responses,
    errors: result.failures + rejected,
    requestsPerSecond: seconds > 0 ? round(result.responses / seconds, 1) : 0,
    bytes: result.bytes,
    bytesPerSecond: seconds > 0 ? Math.round(result.bytes / seconds) : 0,
    latency: {
      min: latency.count === 0 ? 0 : round(latency.min),
      avg: round(latency.mean()),
      p50: round(latency.percentile(50)),
      p90: round(latency.percentile(90)),
      p99: round(latency.percentile(99)),
      max: round(latency.max),
    },
    status: Object.fromEntries([...result.statuses].sort(([a], [b]) => a - b).map(([s, n]) => [String(s), n])),
    failures: Object.fromEntries([...result.errors].sort(([a], [b]) => a.localeCompare(b))),
    coordinatedOmissionCorrected: false as const,
  };
  const thresholds = options.thresholds.map((threshold) => {
    const actual = actualOf(threshold, base);
    const passed = threshold.name === "rps" ? actual >= threshold.limit : actual <= threshold.limit;
    return { name: threshold.name, flag: threshold.flag, limit: threshold.limit, actual, passed };
  });
  // A run where nothing answered measured nothing, whatever the thresholds say.
  const passed = thresholds.every((threshold) => threshold.passed) && result.responses > 0;
  return { ...base, thresholds, passed };
}

/**
 * Milliseconds as a short time: `850 µs`, `12.3 ms`, `1.20 s`.
 *
 * @example
 * ```ts
 * formatMs(0.85); // "850 µs"
 * ```
 */
export function formatMs(ms: number): string {
  if (ms < 1) return `${String(Math.round(ms * 1000))} µs`;
  if (ms < 10) return `${ms.toFixed(2)} ms`;
  if (ms < 1000) return `${ms.toFixed(1)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Bytes as a short size: `512 B`, `20.4 KB`, `3.10 MB` (powers of 1000).
 *
 * @example
 * ```ts
 * formatBytes(20_400); // "20.4 KB"
 * ```
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${String(Math.round(bytes))} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = "B";
  for (const next of units) {
    if (value < 1000) break;
    value /= 1000;
    unit = next;
  }
  return `${value < 10 ? value.toFixed(2) : value.toFixed(1)} ${unit}`;
}

const count = (value: number): string => value.toLocaleString("en-US");

function threshold(result: ThresholdResult): string {
  if (result.name === "errors") return `${count(result.actual)} errors is above --max-errors ${count(result.limit)}`;
  if (result.name === "rps") {
    return `${count(result.actual)} requests per second is below --min-rps ${count(result.limit)}`;
  }
  return `${result.name} ${formatMs(result.actual)} is above ${result.flag} ${formatMs(result.limit)}`;
}

/**
 * The table `whippet bench` prints, then its summary lines (prefixed) and the failed thresholds.
 *
 * @example
 * ```ts
 * const { table, summary, problems } = formatReport(report);
 * ```
 */
export function formatReport(report: BenchReport): { table: string; summary: string; problems: string[] } {
  const l = report.latency;
  const times = [l.min, l.avg, l.p50, l.p90, l.p99, l.max];
  const cells = report.responses === 0 ? times.map(() => "-") : times.map(formatMs);
  const width = Math.max(...cells.map((cell) => cell.length)) + 2;
  const row = (values: readonly string[]): string =>
    values
      .map((value) => value.padEnd(width))
      .join("")
      .trimEnd();
  const statuses = Object.entries(report.status).map(([status, n]) => `${status}: ${count(n)}`);
  const failures = Object.entries(report.failures).map(([kind, n]) => `${kind}: ${count(n)}`);
  const seconds = report.elapsed / 1000;
  const lines = [
    `            ${row(["min", "avg", "p50", "p90", "p99", "max"])}`,
    `Latency     ${row(cells)}`,
    `Requests    ${count(report.requests)} in ${seconds.toFixed(2)} s, ${count(Math.round(report.requestsPerSecond))}/s`,
    `Transfer    ${formatBytes(report.bytes)}, ${formatBytes(report.bytesPerSecond)}/s`,
    `Status      ${statuses.length === 0 ? "none" : statuses.join(", ")}`,
    `Failures    ${failures.length === 0 ? "none" : failures.join(", ")}`,
  ];
  const summary =
    `whippet bench: ${count(Math.round(report.requestsPerSecond))} requests per second, p99 ${cells[4] ?? "-"}, ` +
    `${count(report.errors)} ${report.errors === 1 ? "error" : "errors"}.`;
  const problems = report.thresholds.filter((result) => !result.passed).map((result) => threshold(result));
  if (report.responses === 0) problems.unshift("no request got a response");
  return { table: lines.join("\n"), summary, problems: problems.map((problem) => `whippet bench: ${problem}.`) };
}
