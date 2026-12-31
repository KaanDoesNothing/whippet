/**
 * The flags of `whippet bench <url>` (decision 0770): read into plain options, or a message for a usage error.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** A limit checked after the run; `--max-p99 200ms` is `{ name: "p99", limit: 200 }`. */
export interface BenchThreshold {
  /** `p50`, `p90`, `p99`, `avg`, `errors` (a count) or `rps` (a minimum). */
  readonly name: "p50" | "p90" | "p99" | "avg" | "errors" | "rps";
  /** Milliseconds for latencies, a count for `errors`, requests per second for `rps`. */
  readonly limit: number;
  /** The flag as typed, for messages. */
  readonly flag: string;
}

/**
 * What one run of `whippet bench` does.
 *
 * @example
 * ```ts
 * const options: BenchOptions = { ...parsed, concurrency: 20 };
 * ```
 */
export interface BenchOptions {
  /** Every URL requested, in turn: the URL alone, or each `--path` resolved against it. */
  readonly targets: readonly URL[];
  readonly method: string;
  readonly headers: readonly (readonly [string, string])[];
  readonly body?: string | Uint8Array<ArrayBuffer>;
  /** Milliseconds of measured load, unless `requests` is set. */
  readonly duration: number;
  /** A fixed number of measured requests instead of a duration. */
  readonly requests?: number;
  /**
   * Connections. In the closed loop each waits for its response before the next request; with `rate` it is the most
   * requests in flight at once.
   */
  readonly concurrency: number;
  /** Requests per second for an open loop (decision 0805); without it the loop is closed. */
  readonly rate?: number;
  /** Milliseconds of load before measuring; 0 for none. */
  readonly warmup: number;
  /** Milliseconds one request (headers and body) may take. */
  readonly timeout: number;
  readonly followRedirects: boolean;
  readonly json: boolean;
  readonly yes: boolean;
  readonly thresholds: readonly BenchThreshold[];
}

/** Most connections: a guard against typos, far above what one Bun process drives well. */
export const MAX_CONCURRENCY = 1000;

/** The highest `--rate`, per second: a guard against typos, above what one Bun process sends. */
export const MAX_RATE = 100_000;

/**
 * The usage text of `whippet bench`.
 *
 * @example
 * ```ts
 * io.stderr(`whippet bench: ${message}\n\n${BENCH_USAGE}`);
 * ```
 */
export const BENCH_USAGE = `Usage: whippet bench <url> [options]

  --duration <time>        How long to measure, such as 30s or 2m (default 10s)
  --requests <n>           Measure exactly n requests instead of a duration
  --concurrency <n>        Connections, each sending its next request after the last response (default 10)
  --rate <n>[/s|/m]        Send at a fixed rate instead, such as 500/s, and measure from when each request was due;
                           --concurrency is then the most requests in flight
  --warmup <time>          Load before measuring, not counted (default 1s; 0 for none)
  --method <name>          HTTP method (default GET)
  --header "Name: value"   A request header; repeat for more
  --body <text>            The request body
  --body-file <path>       The request body, read from a file
  --path <path>            A path to request, resolved against the URL; repeat to rotate through several
  --paths-file <path>      A file of paths or URLs, one per line, to rotate through
  --follow-redirects       Follow redirects (default: a redirect is the response)
  --timeout <time>         How long one request may take (default 10s)
  --json                   Print the results as JSON
  --max-p50 | --max-p90 | --max-p99 | --max-avg <time>   Fail when that latency is higher, such as 200ms
  --max-errors <n>         Fail when more requests fail or answer 4xx or 5xx
  --min-rps <n>            Fail when fewer requests per second are answered
  --yes                    Load a server that is not on this machine without asking`;

const TIME_UNITS: Readonly<Record<string, number>> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };

/**
 * Reads a time such as `200ms`, `1.5s`, `2m` or `1h` into milliseconds. A bare number is seconds, as everywhere in
 * Whippet, unless `unitRequired`. Returns `null` for anything else.
 *
 * @example
 * ```ts
 * parseTime("200ms"); // 200
 * parseTime("10"); // 10000
 * parseTime("10", true); // null
 * ```
 */
export function parseTime(value: string, unitRequired = false): number | null {
  const match = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(value);
  if (match === null) return null;
  const unit = match[2];
  if (unit === undefined && unitRequired) return null;
  return Number(match[1]) * (TIME_UNITS[unit ?? "s"] ?? 1000);
}

const LATENCY_FLAGS: Readonly<Record<string, BenchThreshold["name"]>> = {
  "--max-p50": "p50",
  "--max-p90": "p90",
  "--max-p99": "p99",
  "--max-avg": "avg",
};

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/** Turns `--path` values and lines of `--paths-file` into URLs; a message names the first that is not http(s). */
function targetsOf(base: URL, paths: readonly string[]): URL[] | string {
  if (paths.length === 0) return [base];
  const targets: URL[] = [];
  for (const path of paths) {
    let url: URL;
    try {
      url = new URL(path, base);
    } catch {
      return `${JSON.stringify(path)} is not a path or URL.`;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return notHttp(path);
    targets.push(url);
  }
  return targets;
}

function notHttp(value: string): string {
  return `${JSON.stringify(value)} is not an http:// or https:// URL, such as http://localhost:3000/.`;
}

const RATE_UNITS: Readonly<Record<string, number>> = { s: 1, m: 60 };

/**
 * Reads a rate such as `500`, `500/s` or `30/m` into requests per second. Returns `null` for anything else, for 0
 * and above {@link MAX_RATE}.
 *
 * @example
 * ```ts
 * parseRate("500/s"); // 500
 * parseRate("30/m"); // 0.5
 * ```
 */
export function parseRate(value: string): number | null {
  const match = /^(\d+(?:\.\d+)?)(?:\/(s|m))?$/.exec(value);
  if (match === null) return null;
  const rate = Number(match[1]) / (RATE_UNITS[match[2] ?? "s"] ?? 1);
  return rate > 0 && rate <= MAX_RATE ? rate : null;
}

/**
 * Reads the arguments of `whippet bench` (after the command name) relative to `cwd`. Returns the options, or a
 * message for a usage error.
 *
 * @example
 * ```ts
 * parseBenchArgs(["http://localhost:3000", "--concurrency", "50", "--max-p99", "200ms"], process.cwd());
 * parseBenchArgs(["ftp://x"], process.cwd()); // '"ftp://x" is not an http:// or https:// URL, ...'
 * ```
 */
export function parseBenchArgs(args: readonly string[], cwd: string): BenchOptions | string {
  let url: string | undefined;
  let method = "GET";
  const headers: [string, string][] = [];
  let body: string | Uint8Array<ArrayBuffer> | undefined;
  let duration: number | undefined;
  let requests: number | undefined;
  let rate: number | undefined;
  let concurrency = 10;
  let warmup = 1000;
  let timeout = 10_000;
  let followRedirects = false;
  let json = false;
  let yes = false;
  const paths: string[] = [];
  const thresholds: BenchThreshold[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (arg === "--follow-redirects") followRedirects = true;
    else if (arg === "--json") json = true;
    else if (arg === "--yes") yes = true;
    else if (!arg.startsWith("-")) {
      if (url !== undefined) return `one URL only: ${JSON.stringify(arg)} is a second one. Use --path for more.`;
      url = arg;
    } else {
      const value = args[i + 1];
      i += 1;
      if (value === undefined) return `${arg} needs a value.`;
      const latency = LATENCY_FLAGS[arg];
      if (latency !== undefined) {
        const limit = parseTime(value, true);
        if (limit === null) return `${arg} needs a time with a unit, such as 200ms or 1.5s.`;
        thresholds.push({ name: latency, limit, flag: arg });
      } else if (arg === "--max-errors") {
        if (!/^\d+$/.test(value)) return "--max-errors needs a whole number, such as 0.";
        thresholds.push({ name: "errors", limit: Number(value), flag: arg });
      } else if (arg === "--min-rps") {
        if (!/^\d+(?:\.\d+)?$/.test(value)) return "--min-rps needs a number of requests per second.";
        thresholds.push({ name: "rps", limit: Number(value), flag: arg });
      } else if (arg === "--duration" || arg === "--warmup" || arg === "--timeout") {
        const time = parseTime(value);
        if (time === null || (time === 0 && arg !== "--warmup")) {
          return `${arg} needs a time such as 10s, 500ms or 2m.`;
        }
        if (arg === "--duration") duration = time;
        else if (arg === "--warmup") warmup = time;
        else timeout = time;
      } else if (arg === "--requests") {
        if (!/^[1-9]\d{0,9}$/.test(value)) return "--requests needs a whole number above 0.";
        requests = Number(value);
      } else if (arg === "--rate") {
        const parsed = parseRate(value);
        if (parsed === null) {
          return `--rate needs requests per second from above 0 to ${MAX_RATE.toLocaleString("en-US")}, such as 500/s or 30/m.`;
        }
        rate = parsed;
      } else if (arg === "--concurrency") {
        concurrency = Number(value);
        if (!/^\d+$/.test(value) || concurrency < 1 || concurrency > MAX_CONCURRENCY) {
          return `--concurrency needs a number from 1 to ${String(MAX_CONCURRENCY)}.`;
        }
      } else if (arg === "--method") {
        if (!TOKEN.test(value)) return "--method needs a method name, such as GET or POST.";
        method = value.toUpperCase();
      } else if (arg === "--header") {
        const colon = value.indexOf(":");
        const name = value.slice(0, colon).trim();
        if (colon < 1 || !TOKEN.test(name)) return `--header needs "Name: value", not ${JSON.stringify(value)}.`;
        headers.push([name, value.slice(colon + 1).trim()]);
      } else if (arg === "--body" || arg === "--body-file") {
        if (body !== undefined) return "give one --body or --body-file.";
        if (arg === "--body") body = value;
        else {
          try {
            body = readFileSync(resolve(cwd, value));
          } catch {
            return `--body-file: cannot read ${value}.`;
          }
        }
      } else if (arg === "--path") paths.push(value);
      else if (arg === "--paths-file") {
        let text: string;
        try {
          text = readFileSync(resolve(cwd, value), "utf8");
        } catch {
          return `--paths-file: cannot read ${value}.`;
        }
        const lines = text
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line !== "" && !line.startsWith("#"));
        if (lines.length === 0) return `--paths-file: ${value} has no paths.`;
        paths.push(...lines);
      } else return `unknown option ${arg}.`;
    }
  }
  if (url === undefined) return "name the URL to load, such as http://localhost:3000/.";
  if (duration !== undefined && requests !== undefined) return "give --duration or --requests, not both.";
  let base: URL;
  try {
    base = new URL(url);
  } catch {
    return notHttp(url);
  }
  if (base.protocol !== "http:" && base.protocol !== "https:") return notHttp(url);
  const targets = targetsOf(base, paths);
  if (typeof targets === "string") return targets;
  if (body !== undefined && (method === "GET" || method === "HEAD")) return `a ${method} request cannot have a body.`;
  return {
    targets,
    method,
    headers,
    ...(body === undefined ? {} : { body }),
    duration: duration ?? 10_000,
    ...(requests === undefined ? {} : { requests }),
    concurrency,
    ...(rate === undefined ? {} : { rate }),
    warmup,
    timeout,
    followRedirects,
    json,
    yes,
    thresholds,
  };
}

/**
 * Whether a host is this machine: `localhost`, `*.localhost`, `127.0.0.0/8`, `::1` or `0.0.0.0`.
 *
 * @example
 * ```ts
 * isLocalHost("127.0.0.1"); // true
 * isLocalHost("example.com"); // false
 * ```
 */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "::1" ||
    host === "0.0.0.0" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
  );
}
