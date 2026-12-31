/**
 * Sending telemetry over OTLP/HTTP (decision 0722): a batching queue with a memory bound, one request in flight,
 * and retries of 408, 429, 502, 503, 504 and network errors with exponential backoff and jitter, honoring
 * `Retry-After`. Other statuses drop the batch; a partial success is logged and never retried, as the OTLP
 * specification requires. Bodies are JSON or protobuf, optionally gzipped (decision 0760); spans, metrics and log
 * records share this exporter.
 */
import { otlpBody, type OtlpProtocol } from "./otlp-proto";
import { partialSuccess, type ProtoMessage } from "./protobuf";

/**
 * Options of {@link batchExporter}.
 *
 * @example
 * ```ts
 * const options: BatchExporterOptions<FinishedSpan> = {
 *   url: "http://localhost:4318/v1/traces",
 *   headers: {},
 *   encode: (spans) => encodeSpans(spans, resource),
 *   warn: (message) => log.warn(message),
 * };
 * ```
 */
export interface BatchExporterOptions<T> {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  /** Builds the OTLP/JSON object of one request; protobuf is written from it with `message`. */
  readonly encode: (items: readonly T[]) => unknown;
  /** `"http/json"` (default) or `"http/protobuf"`. */
  readonly protocol?: OtlpProtocol;
  /** The field table of the request message, needed for protobuf. */
  readonly message?: ProtoMessage;
  /** `"gzip"` compresses each body and sends `Content-Encoding: gzip`. Default `"none"`. */
  readonly compression?: "gzip" | "none";
  readonly warn: (message: string) => void;
  /** Most items waiting; more are dropped and counted. Default 2048. */
  readonly maxQueue?: number;
  /** Most items per request. Default 512. */
  readonly maxBatch?: number;
  /** How long an item may wait before a request is sent, in ms. Default 5000. */
  readonly delay?: number;
  /** How long one request may take, in ms. Default 10 000. */
  readonly timeout?: number;
  /** Tries after the first. Default 5. */
  readonly retries?: number;
  /** The first backoff in ms, doubled per try up to 30 s. Default 1000. */
  readonly backoff?: number;
  /** The `fetch` to send with: the original one, so exports are never traced themselves. */
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
  readonly sleep?: (ms: number) => Promise<void>;
}

/**
 * A running exporter.
 *
 * @example
 * ```ts
 * exporter.add(span);
 * await exporter.shutdown();
 * ```
 */
export interface BatchExporter<T> {
  add(item: T): void;
  /** Sends everything waiting now. */
  flush(): Promise<void>;
  /** Sends what is waiting and stops the timer. */
  shutdown(): Promise<void>;
  /** Items dropped because the queue was full or a batch could not be sent. */
  dropped(): number;
  /** Items waiting. */
  pending(): number;
}

const RETRYABLE = new Set([408, 429, 502, 503, 504]);
const MAX_BACKOFF = 30_000;
/** Warnings about the collector are repeated at most once a minute. */
const WARN_EVERY = 60_000;

/**
 * The wait a `Retry-After` header asks for, in ms: seconds or an HTTP date. `null` when absent or invalid.
 *
 * @example
 * ```ts
 * retryAfter("3"); // 3000
 * ```
 */
export function retryAfter(value: string | null, now = Date.now()): number | null {
  if (value === null || value.trim() === "") return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

/** The original `fetch`, captured before the outgoing-request instrumentation can replace it. */
const originalFetch: typeof fetch = globalThis.fetch;

/**
 * A batching OTLP/HTTP JSON exporter.
 *
 * @example
 * ```ts
 * const spans = batchExporter({ url, headers, encode: (items) => encodeSpans(items, resource), warn: console.warn });
 * spans.add(finished);
 * ```
 */
export function batchExporter<T>(options: BatchExporterOptions<T>): BatchExporter<T> {
  const maxQueue = options.maxQueue ?? 2048;
  const maxBatch = options.maxBatch ?? 512;
  const timeout = options.timeout ?? 10_000;
  const retries = options.retries ?? 5;
  const backoff = options.backoff ?? 1000;
  const send = options.fetch ?? ((url: string, init: RequestInit) => originalFetch(url, init));
  const sleep = options.sleep ?? ((ms: number) => Bun.sleep(ms));
  const queue: T[] = [];
  let droppedCount = 0;
  let lastWarning = -Infinity;
  let running: Promise<void> = Promise.resolve();
  let soon = false;

  const warn = (message: string): void => {
    const at = Date.now();
    if (at - lastWarning < WARN_EVERY) return;
    lastWarning = at;
    options.warn(message);
  };

  /** One request; `"retry"` with a wait, or `"done"` (sent, or dropped for good). */
  const post = async (
    body: string | Uint8Array<ArrayBuffer>,
    contentType: string,
  ): Promise<{ readonly retry: number | null }> => {
    let response: Response;
    try {
      response = await send(options.url, {
        method: "POST",
        headers: {
          ...options.headers,
          "content-type": contentType,
          ...(options.compression === "gzip" ? { "content-encoding": "gzip" } : {}),
        },
        body,
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      warn(
        `whippet telemetry: could not reach ${options.url}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { retry: 0 };
    }
    if (response.ok) {
      // The collector answers in the encoding it was sent (OTLP/HTTP).
      if (response.headers.get("content-type")?.includes("protobuf") === true) {
        partialProto(new Uint8Array(await response.arrayBuffer().catch(() => new ArrayBuffer(0))));
      } else {
        partial(await response.text().catch(() => ""));
      }
      return { retry: null };
    }
    await response.body?.cancel().catch(() => undefined);
    if (RETRYABLE.has(response.status)) return { retry: retryAfter(response.headers.get("retry-after")) ?? 0 };
    warn(`whippet telemetry: ${options.url} answered ${String(response.status)}; the batch was dropped.`);
    throw new Error("not retryable");
  };

  /** A 200 with `partialSuccess` set: the collector refused some items. Logged, never retried. */
  const partial = (text: string): void => {
    if (text === "") return;
    try {
      const body: unknown = JSON.parse(text);
      const detail: unknown = typeof body === "object" && body !== null ? Reflect.get(body, "partialSuccess") : null;
      if (typeof detail !== "object" || detail === null) return;
      const rejected = Object.entries(detail).find(([key]) => key.startsWith("rejected"));
      const message: unknown = Reflect.get(detail, "errorMessage");
      if (rejected !== undefined && Number(rejected[1]) > 0) {
        warn(
          `whippet telemetry: the collector rejected ${String(rejected[1])} items` +
            (typeof message === "string" && message !== "" ? `: ${message}` : "."),
        );
      }
    } catch {
      // Not JSON: nothing to report.
    }
  };

  const partialProto = (bytes: Uint8Array): void => {
    const found = partialSuccess(bytes);
    if (found === null || found.rejected <= 0) return;
    warn(
      `whippet telemetry: the collector rejected ${String(found.rejected)} items` +
        (found.message === "" ? "." : `: ${found.message}`),
    );
  };

  const sendBatch = async (batch: readonly T[]): Promise<void> => {
    const encoded = otlpBody(options.protocol ?? "http/json", options.message ?? [], options.encode(batch));
    // gzip is the only compression the OTLP specification defines.
    const body = options.compression === "gzip" ? Bun.gzipSync(encoded.body) : encoded.body;
    for (let attempt = 0; ; attempt++) {
      let result: { readonly retry: number | null };
      try {
        result = await post(body, encoded.contentType);
      } catch {
        droppedCount += batch.length;
        return;
      }
      if (result.retry === null) return;
      if (attempt >= retries) {
        droppedCount += batch.length;
        warn(`whippet telemetry: gave up on ${options.url} after ${String(retries + 1)} tries; the batch was dropped.`);
        return;
      }
      // Exponential backoff with jitter (half to the full step), unless the collector said how long to wait.
      const step = Math.min(MAX_BACKOFF, backoff * 2 ** attempt);
      await sleep(result.retry > 0 ? Math.min(result.retry, MAX_BACKOFF) : step / 2 + Math.random() * (step / 2));
    }
  };

  const drain = (): Promise<void> => {
    running = running.then(async () => {
      while (queue.length > 0) await sendBatch(queue.splice(0, maxBatch));
    });
    return running;
  };

  const timer = setInterval(() => {
    if (queue.length > 0) void drain();
  }, options.delay ?? 5000);
  timer.unref();

  return {
    add(item) {
      if (queue.length >= maxQueue) {
        droppedCount += 1;
        return;
      }
      queue.push(item);
      if (queue.length >= maxBatch && !soon) {
        soon = true;
        queueMicrotask(() => {
          soon = false;
          void drain();
        });
      }
    },
    flush: drain,
    async shutdown() {
      clearInterval(timer);
      await drain();
    },
    dropped: () => droppedCount,
    pending: () => queue.length,
  };
}
