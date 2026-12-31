/**
 * The results of `whippet bench` as JSON and as a table, and the threshold checks that make it a CI gate.
 */
import type { BenchOptions, BenchThreshold } from "./args";
import type { LatencyHistogram } from "./histogram";
import type { LoadResult } from "./load";

/** One threshold after the run. */
export interface ThresholdResult {
  readonly name: BenchThreshold["name"];
  readonly flag: string;
  readonly limit: number;
  readonly actual: number;
  readonly passed: boolean;
}

/** Latency percentiles in milliseconds. */
export interface LatencySummary {
  readonly min: number;
  readonly avg: number;
  readonly p50: number;
  readonly p90: number;
  readonly p99: number;
  readonly max: number;
}

/** One URL's row when several rotate (decision 0806). */
export interface PathReport {
  readonly url: string;
  readonly requests: number;
  /** Requests without a response, not sent, or answered with a 4xx or 5xx status. */
  readonly errors: number;
  readonly p50: number;
  readonly p99: number;
}

/** The schedule of rate mode and how well it was kept (decision 0805). */
export interface RateReport {
  /** Requests per second asked for. */
  readonly target: number;
  /** Requests per second sent. */
  readonly achieved: number;
  /** Requests that waited for a free connection, all `concurrency` being in flight. */
  readonly late: number;
  /** Requests due before the end but never sent; they are also failures (`"not sent"`) and errors. */
  readonly notSent: number;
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
  /** `null` in the closed loop. */
  readonly rate: RateReport | null;
  readonly warmup: number;
  readonly elapsed: number;
  readonly requests: number;
  readonly responses: number;
  /** Requests without a response plus responses with a 4xx or 5xx status. */
  readonly errors: number;
  readonly requestsPerSecond: number;
  readonly bytes: number;
  readonly bytesPerSecond: number;
  /** From the send in the closed loop; from when each request was due in rate mode. */
  readonly latency: LatencySummary;
  /** Rate mode only: from the actual send, without the wait for a connection. `null` in the closed loop. */
  readonly serviceTime: LatencySummary | null;
  /** Responses by status code. */
  readonly status: Readonly<Record<string, number>>;
  /** Requests without a response, by kind. */
  readonly failures: Readonly<Record<string, number>>;
  /** One row per URL when 2 to 100 distinct URLs rotate, otherwise `null`. */
  readonly paths: readonly PathReport[] | null;
  /** True in rate mode, where latency runs from when each request was due; false in the closed loop. */
  readonly coordinatedOmissionCorrected: boolean;
  readonly thresholds: readonly ThresholdResult[];
  readonly passed: boolean;
}

const round = (value: number, digits = 3): number => Number(value.toFixed(digits));

function summarize(histogram: LatencyHistogram): LatencySummary {
  return {
    min: histogram.count === 0 ? 0 : round(histogram.min),
    avg: round(histogram.mean()),
    p50: round(histogram.percentile(50)),
    p90: round(histogram.percentile(90)),
    p99: round(histogram.percentile(99)),
    max: round(histogram.max),
  };
}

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
  const { rate } = result;
  const base = {
    url: options.targets.length === 1 ? (options.targets[0]?.href ?? "") : (options.targets[0]?.origin ?? ""),
    method: options.method,
    concurrency: options.concurrency,
    rate:
      rate === undefined
        ? null
        : { target: rate.target, achieved: round(rate.achieved, 1), late: rate.late, notSent: rate.notSent },
    warmup: options.warmup,
    elapsed: round(result.elapsed),
    requests,
    responses: result.responses,
    errors: result.failures + rejected,
    requestsPerSecond: seconds > 0 ? round(result.responses / seconds, 1) : 0,
    bytes: result.bytes,
    bytesPerSecond: seconds > 0 ? Math.round(result.bytes / seconds) : 0,
    latency: summarize(result.latency),
    serviceTime: rate === undefined ? null : summarize(rate.serviceTime),
    status: Object.fromEntries([...result.statuses].sort(([a], [b]) => a - b).map(([s, n]) => [String(s), n])),
    failures: Object.fromEntries([...result.errors].sort(([a], [b]) => a.localeCompare(b))),
    paths:
      result.paths === null
        ? null
        : [...result.paths].map(([url, path]) => ({
            url,
            requests: path.requests,
            errors: path.errors,
            p50: round(path.latency.percentile(50)),
            p99: round(path.latency.percentile(99)),
          })),
    coordinatedOmissionCorrected: rate !== undefined,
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
export function formatReport(report: BenchReport): {
  table: string;
  summary: string;
  problems: string[];
  notes: string[];
} {
  const timesOf = (l: LatencySummary): string[] =>
    report.responses === 0 ? Array<string>(6).fill("-") : [l.min, l.avg, l.p50, l.p90, l.p99, l.max].map(formatMs);
  const cells = timesOf(report.latency);
  const service = report.serviceTime === null ? null : timesOf(report.serviceTime);
  const width = Math.max(...[...cells, ...(service ?? [])].map((cell) => cell.length)) + 2;
  const row = (values: readonly string[]): string =>
    values
      .map((value) => value.padEnd(width))
      .join("")
      .trimEnd();
  const statuses = Object.entries(report.status).map(([status, n]) => `${status}: ${count(n)}`);
  const failures = Object.entries(report.failures).map(([kind, n]) => `${kind}: ${count(n)}`);
  const seconds = report.elapsed / 1000;
  const { rate } = report;
  // Whole requests per second, as on the Requests line, except for a slow schedule such as 30/m.
  const sent = rate === null ? 0 : rate.achieved < 100 ? rate.achieved : Math.round(rate.achieved);
  const lines = [
    `            ${row(["min", "avg", "p50", "p90", "p99", "max"])}`,
    `Latency     ${row(cells)}`,
    ...(service === null ? [] : [`Service     ${row(service)}`]),
    `Requests    ${count(report.requests)} in ${seconds.toFixed(2)} s, ${count(Math.round(report.requestsPerSecond))}/s`,
    ...(rate === null
      ? []
      : [
          `Rate        target ${count(rate.target)}/s, sent ${count(sent)}/s, ${count(rate.late)} late, ` +
            `${count(rate.notSent)} not sent`,
        ]),
    `Transfer    ${formatBytes(report.bytes)}, ${formatBytes(report.bytesPerSecond)}/s`,
    `Status      ${statuses.length === 0 ? "none" : statuses.join(", ")}`,
    `Failures    ${failures.length === 0 ? "none" : failures.join(", ")}`,
  ];
  if (report.paths !== null) lines.push("", pathTable(report.paths, report.url));
  const target = rate === null ? "" : ` (target ${count(rate.target)}/s)`;
  const summary =
    `whippet bench: ${count(Math.round(report.requestsPerSecond))} requests per second${target}, ` +
    `p99 ${cells[4] ?? "-"}, ${count(report.errors)} ${report.errors === 1 ? "error" : "errors"}.`;
  const problems = report.thresholds.filter((result) => !result.passed).map((result) => threshold(result));
  if (report.responses === 0) problems.unshift("no request got a response");
  const notes: string[] = [];
  if (rate !== null && rate.late > 0) {
    notes.push(
      `${count(rate.late)} ${rate.late === 1 ? "request" : "requests"} waited for a free connection with ` +
        `${count(report.concurrency)} in flight, and their latency counts the wait: raise --concurrency to hold the rate`,
    );
  }
  if (rate !== null && rate.notSent > 0) {
    notes.push(
      `${count(rate.notSent)} ${rate.notSent === 1 ? "request was" : "requests were"} due but not sent before the ` +
        "end, and count as errors",
    );
  }
  const prefix = (line: string): string => `whippet bench: ${line}.`;
  return { table: lines.join("\n"), summary, problems: problems.map(prefix), notes: notes.map(prefix) };
}

/** The per-path table: one row per URL, written as a path when it is on the report's origin. */
function pathTable(paths: readonly PathReport[], url: string): string {
  const origin = new URL(url).origin;
  const label = (href: string): string => {
    const target = new URL(href);
    return target.origin === origin ? `${target.pathname}${target.search}` : href;
  };
  const rows = [
    ["Path", "Requests", "Errors", "p50", "p99"],
    ...paths.map((path) => {
      // A URL that never answered has no latency to show.
      const answered = path.p99 > 0;
      return [
        label(path.url),
        count(path.requests),
        count(path.errors),
        answered ? formatMs(path.p50) : "-",
        answered ? formatMs(path.p99) : "-",
      ];
    }),
  ];
  const widths = [0, 1, 2, 3, 4].map((column) => Math.max(...rows.map((cells) => (cells[column] ?? "").length)) + 2);
  return rows
    .map((cells) =>
      cells
        .map((cell, column) => cell.padEnd(widths[column] ?? 0))
        .join("")
        .trimEnd(),
    )
    .join("\n");
}
