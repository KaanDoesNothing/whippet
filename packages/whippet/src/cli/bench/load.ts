/**
 * The load loops of `whippet bench`. The closed loop (decision 0771): a fixed number of connections, each sending
 * its next request when the last response has been read to the end. The open loop of `--rate` (decision 0805):
 * requests sent on a fixed schedule, their latency measured from when they were due. Nothing is retried.
 */
import type { BenchOptions } from "./args";
import { LatencyHistogram } from "./histogram";

/**
 * One URL's share of a run when several rotate (decision 0806).
 *
 * @example
 * ```ts
 * for (const [href, path] of result.paths ?? []) console.log(href, path.latency.percentile(99));
 * ```
 */
export interface PathResult {
  /** Requests for this URL: sent, plus any due but never sent in rate mode. */
  requests: number;
  /** Requests without a response, never sent, or answered with a 4xx or 5xx status. */
  errors: number;
  /** Latency of its responses, corrected in rate mode as the overall latency is. */
  readonly latency: LatencyHistogram;
}

/**
 * What rate mode adds to a run (decision 0805).
 *
 * @example
 * ```ts
 * if (result.rate !== undefined && result.rate.late > 0) console.log("raise --concurrency");
 * ```
 */
export interface RateResult {
  /** Requests per second asked for. */
  readonly target: number;
  /** Requests sent per second, from the first due time to the last send. */
  readonly achieved: number;
  /** Requests that waited for a free connection because `concurrency` requests were in flight. */
  readonly late: number;
  /** Requests due before the end of `--duration` that could not be sent by then; also counted as failures. */
  readonly notSent: number;
  /** Time from the actual send to the end of the body, without any wait before the send. */
  readonly serviceTime: LatencyHistogram;
}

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
  /** Requests without one: timeouts, refused or reset connections and the like, and in rate mode those not sent. */
  readonly failures: number;
  /** Milliseconds from the first request to the last response, on the monotonic clock. */
  readonly elapsed: number;
  /** Response body bytes, as received (still compressed when the server compressed them). */
  readonly bytes: number;
  /** From the send in the closed loop; from the time the request was due in rate mode. */
  readonly latency: LatencyHistogram;
  /** Responses by status code. */
  readonly statuses: ReadonlyMap<number, number>;
  /** Failures by kind, such as `timeout` or `connection refused`. */
  readonly errors: ReadonlyMap<string, number>;
  /** Results by URL when 2 to {@link MAX_PATHS} distinct URLs rotate, in the order given; otherwise `null`. */
  readonly paths: ReadonlyMap<string, PathResult> | null;
  /** Present in rate mode only. */
  readonly rate?: RateResult;
}

/** Most distinct URLs given a row each: a histogram is about 92 KB, so 100 of them stay under 10 MB. */
export const MAX_PATHS = 100;

/** The failure kind of a request that was due in rate mode but not sent before the end of the run. */
export const NOT_SENT = "not sent";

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

/** How long a phase runs: a duration, or a number of requests. */
interface Length {
  readonly duration: number;
  readonly requests?: number;
}

/**
 * Waits until `time` on the monotonic clock. Timers wake up to a millisecond late (measured on Bun 1.5.0), which in
 * rate mode would count as latency, so the timer is set a millisecond short and the rest is spent yielding to the
 * event loop. When the time has passed it returns at once, so requests due meanwhile go out together and the rate
 * holds.
 */
async function until(time: number): Promise<void> {
  const wait = time - performance.now() - 1;
  if (wait > 0) await Bun.sleep(wait);
  while (performance.now() < time) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
}

function newPath(): PathResult {
  return { requests: 0, errors: 0, latency: new LatencyHistogram() };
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
  const { targets } = options;
  const first = targets[0];
  if (first === undefined) throw new Error("whippet bench needs at least one URL.");
  // Its own keep-alive pool, closed after the run so no idle socket keeps the process alive.
  const session = new Bun.FetchSession();
  const headers = new Headers(options.headers.map(([name, value]): [string, string] => [name, value]));
  const latency = new LatencyHistogram();
  const serviceTime = new LatencyHistogram();
  const statuses = new Map<number, number>();
  const errors = new Map<string, number>();
  const distinct = new Set(targets.map((url) => url.href));
  const paths =
    distinct.size < 2 || distinct.size > MAX_PATHS
      ? null
      : new Map([...distinct].map((href): [string, PathResult] => [href, newPath()]));
  let responses = 0;
  let failures = 0;
  let bytes = 0;
  let late = 0;
  let notSent = 0;
  let achieved = 0;

  /** The URL of the request with this index: the targets in turn. */
  const targetOf = (index: number): URL => targets[index % targets.length] ?? first;

  function fail(target: URL, kind: string): void {
    failures += 1;
    increment(errors, kind);
    const path = paths?.get(target.href);
    if (path !== undefined) {
      path.requests += 1;
      path.errors += 1;
    }
  }

  /**
   * Sends one request and reads its body. `due` is when it should have been sent (rate mode): its latency runs from
   * then, so a request that waited for a connection counts the wait. Without it latency runs from the send.
   */
  async function one(target: URL, record: boolean, due?: number): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new DOMException("The request timed out.", "TimeoutError"));
    }, options.timeout);
    const start = performance.now();
    try {
      const response = await session.fetch(target, {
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
      const end = performance.now();
      if (!record) return;
      const took = end - (due ?? start);
      responses += 1;
      bytes += body.byteLength;
      latency.record(took);
      if (due !== undefined) serviceTime.record(end - start);
      increment(statuses, response.status);
      const path = paths?.get(target.href);
      if (path !== undefined) {
        path.requests += 1;
        if (response.status >= 400) path.errors += 1;
        path.latency.record(took);
      }
    } catch (error) {
      if (record) fail(target, errorKind(controller.signal.aborted ? controller.signal.reason : error));
    } finally {
      clearTimeout(timer);
    }
  }

  function ticker(name: LoadProgress["phase"], started: number): () => void {
    if (onProgress === undefined) return () => undefined;
    const interval = setInterval(() => {
      onProgress({ phase: name, elapsed: performance.now() - started, done: responses + failures, failures });
    }, 1000);
    return () => {
      clearInterval(interval);
    };
  }

  /** The closed loop: each connection sends its next request once the last response is read. */
  async function closed(record: boolean, name: LoadProgress["phase"], length: Length): Promise<number> {
    const started = performance.now();
    const { requests } = length;
    const done = (sent: number): boolean =>
      requests === undefined ? performance.now() - started >= length.duration : sent >= requests;
    let sent = 0;
    const stop = ticker(name, started);
    const connection = async (): Promise<void> => {
      while (!done(sent)) {
        const target = targetOf(sent);
        sent += 1;
        await one(target, record);
      }
    };
    try {
      await Promise.all(Array.from({ length: options.concurrency }, connection));
    } finally {
      stop();
    }
    return performance.now() - started;
  }

  /**
   * The open loop (decision 0805): request i is due at `started + i / rate`, whatever happened to the others. When
   * `concurrency` requests are in flight the next one waits for a free connection and is counted late; its latency
   * still runs from when it was due. With a duration, requests due before the end but not sent by then are failures.
   */
  async function open(record: boolean, name: LoadProgress["phase"], length: Length, rate: number): Promise<number> {
    const interval = 1000 / rate;
    const started = performance.now();
    const deadline = length.requests === undefined ? started + length.duration : Infinity;
    // The margin keeps rounding from planning one request too many, such as a 31st for 10 s at 3/s.
    const planned = length.requests ?? Math.ceil((length.duration * rate) / 1000 - 1e-9);
    const inFlight = new Set<Promise<void>>();
    const stop = ticker(name, started);
    let sent = 0;
    let lastSend = started;
    try {
      while (sent < planned) {
        const due = started + sent * interval;
        await until(due);
        const waited = inFlight.size >= options.concurrency;
        while (inFlight.size >= options.concurrency && performance.now() < deadline) {
          const left = deadline - performance.now();
          await Promise.race(left === Infinity ? inFlight : [...inFlight, Bun.sleep(left)]);
        }
        // Still no free connection at the end: this request and the rest are not sent. A timer that woke just past
        // the end does not stop a request that was due before it.
        if (inFlight.size >= options.concurrency) break;
        // Late means sent late; a request that waited until the end is counted as not sent instead.
        if (waited && record) late += 1;
        const request: Promise<void> = one(targetOf(sent), record, due).finally(() => inFlight.delete(request));
        inFlight.add(request);
        lastSend = performance.now();
        sent += 1;
      }
      await Promise.all(inFlight);
    } finally {
      stop();
    }
    if (record) {
      for (let index = sent; index < planned; index += 1) fail(targetOf(index), NOT_SENT);
      notSent = planned - sent;
      // Sent per second over the time sending took, counting one interval for the last: on schedule this is the rate.
      achieved = sent === 0 ? 0 : (sent * 1000) / (lastSend - started + interval);
    }
    return performance.now() - started;
  }

  const run = (record: boolean, name: LoadProgress["phase"], length: Length): Promise<number> =>
    options.rate === undefined ? closed(record, name, length) : open(record, name, length, options.rate);

  try {
    if (options.warmup > 0) await run(false, "warmup", { duration: options.warmup });
    const length: Length =
      options.requests === undefined
        ? { duration: options.duration }
        : { duration: options.duration, requests: options.requests };
    const elapsed = await run(true, "measure", length);
    const result = { responses, failures, elapsed, bytes, latency, statuses, errors, paths };
    if (options.rate === undefined) return result;
    return { ...result, rate: { target: options.rate, achieved, late, notSent, serviceTime } };
  } finally {
    session.close();
  }
}
