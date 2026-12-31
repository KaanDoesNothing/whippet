/**
 * The load loop of `whippet bench` (decision 0771): a fixed number of connections, each sending its next request
 * when the last response has been read to the end. Nothing is retried.
 */
import type { BenchOptions } from "./args";
import { LatencyHistogram } from "./histogram";

/**
 * What a run measured.
 *
 * @example
 * ```ts
 * const result = await runLoad(options);
 * result.latency.percentile(99);
 * ```
 */
export interface LoadResult {
  /** Requests with a complete response, whatever its status. */
  readonly responses: number;
  /** Requests without one: timeouts, refused or reset connections and the like. */
  readonly failures: number;
  /** Milliseconds from the first request to the last response, on the monotonic clock. */
  readonly elapsed: number;
  /** Response body bytes, as received (still compressed when the server compressed them). */
  readonly bytes: number;
  readonly latency: LatencyHistogram;
  /** Responses by status code. */
  readonly statuses: ReadonlyMap<number, number>;
  /** Failures by kind, such as `timeout` or `connection refused`. */
  readonly errors: ReadonlyMap<string, number>;
}

/** Progress shown while a run goes on, once a second. */
export interface LoadProgress {
  readonly phase: "warmup" | "measure";
  readonly elapsed: number;
  readonly done: number;
  readonly failures: number;
}

/** Names what went wrong with a request in a few stable words. */
export function errorKind(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  const text = `${name} ${code} ${error instanceof Error ? error.message : String(error)}`.toLowerCase();
  if (name === "TimeoutError" || /timeout|timed out/.test(text)) return "timeout";
  if (text.includes("refused")) return "connection refused";
  if (/reset|closed|socket|econnaborted|epipe/.test(text)) return "connection closed";
  if (text.includes("redirect")) return "too many redirects";
  if (/dns|enotfound|getaddrinfo|resolve/.test(text)) return "host not found";
  if (/certificate|tls|ssl/.test(text)) return "tls";
  return "other";
}

function increment<K>(counts: Map<K, number>, key: K): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

interface Phase {
  readonly until: (started: number, sent: number) => boolean;
  readonly record: boolean;
}

/**
 * Runs the warm-up (not counted) and then the measured load, and returns what was measured.
 *
 * @example
 * ```ts
 * const result = await runLoad(options, (progress) => io.progress(progress));
 * ```
 */
export async function runLoad(
  options: BenchOptions,
  onProgress?: (progress: LoadProgress) => void,
): Promise<LoadResult> {
  // Its own keep-alive pool, closed after the run so no idle socket keeps the process alive.
  const session = new Bun.FetchSession();
  const headers = new Headers(options.headers.map(([name, value]): [string, string] => [name, value]));
  let next = 0;
  const latency = new LatencyHistogram();
  const statuses = new Map<number, number>();
  const errors = new Map<string, number>();
  let responses = 0;
  let failures = 0;
  let bytes = 0;

  async function one(record: boolean): Promise<void> {
    const target = options.targets[next % options.targets.length] ?? options.targets[0];
    next += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new DOMException("The request timed out.", "TimeoutError"));
    }, options.timeout);
    const start = performance.now();
    try {
      const response = await session.fetch(target ?? "", {
        method: options.method,
        headers,
        ...(options.body === undefined ? {} : { body: options.body }),
        redirect: options.followRedirects ? "follow" : "manual",
        // Count what crossed the network, and spend no time inflating it.
        decompress: false,
        signal: controller.signal,
      });
      // The whole body is part of the latency: a server that streams slowly is slow.
      const body = await response.arrayBuffer();
      const took = performance.now() - start;
      if (!record) return;
      responses += 1;
      bytes += body.byteLength;
      latency.record(took);
      increment(statuses, response.status);
    } catch (error) {
      if (!record) return;
      failures += 1;
      increment(errors, errorKind(controller.signal.aborted ? controller.signal.reason : error));
    } finally {
      clearTimeout(timer);
    }
  }

  async function phase({ until, record }: Phase, name: LoadProgress["phase"]): Promise<number> {
    const started = performance.now();
    let sent = 0;
    const ticker =
      onProgress === undefined
        ? undefined
        : setInterval(() => {
            onProgress({ phase: name, elapsed: performance.now() - started, done: responses + failures, failures });
          }, 1000);
    const connection = async (): Promise<void> => {
      while (!until(started, sent)) {
        sent += 1;
        await one(record);
      }
    };
    try {
      await Promise.all(Array.from({ length: options.concurrency }, connection));
    } finally {
      clearInterval(ticker);
    }
    return performance.now() - started;
  }

  try {
    if (options.warmup > 0) {
      await phase({ until: (started) => performance.now() - started >= options.warmup, record: false }, "warmup");
    }
    const { requests } = options;
    const until =
      requests === undefined
        ? (started: number) => performance.now() - started >= options.duration
        : (_started: number, sent: number) => sent >= requests;
    const elapsed = await phase({ until, record: true }, "measure");
    return { responses, failures, elapsed, bytes, latency, statuses, errors };
  } finally {
    session.close();
  }
}
