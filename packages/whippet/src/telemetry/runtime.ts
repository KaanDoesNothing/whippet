/**
 * Starting and stopping telemetry in a process (decision 0724): the span pipeline (sampling, exporter, the
 * DevTools' recent spans), the traced global `fetch`, the periodic OTLP metrics export and the export of log
 * records (decision 0761).
 */
import { setLogTap, type LogLevel } from "../log/logger";
import { secretKeys } from "../log/redact";
import { setApiLogSink } from "./otel-logs";
import { batchExporter, type BatchExporter, type BatchExporterOptions } from "./exporter";
import { encodeLogs, exportedLog, type ExportedLog } from "./logs";
import { collectMetrics, setMetricsEnabled } from "./metrics";
import { encodeMetrics, encodeSpans } from "./otlp";
import { LOGS_REQUEST, METRICS_REQUEST, TRACES_REQUEST } from "./otlp-proto";
import { registerOtelApi, type ApiLoader } from "./otel-register";
import { instrumentFetch } from "./outgoing";
import type { ProtoMessage } from "./protobuf";
import { activeSpan, setPipeline, type Attributes, type FinishedSpan } from "./tracer";
import type { SignalConfig, TelemetryConfig } from "./config";

/**
 * A running telemetry setup.
 *
 * @example
 * ```ts
 * const telemetry = startTelemetry(config, { log });
 * await telemetry.stop();
 * ```
 */
export interface TelemetryRuntime {
  /** Sends what is waiting now. */
  flush(): Promise<void>;
  /** Sends what is waiting and turns tracing and the framework's metrics off. */
  stop(): Promise<void>;
}

/**
 * Options of {@link startTelemetry}.
 *
 * @example
 * ```ts
 * const options: StartTelemetryOptions = { warn: (message) => log.warn(message), info: (message, fields) => log.info(message, fields) };
 * ```
 */
export interface StartTelemetryOptions {
  readonly warn: (message: string) => void;
  /** Where the console exporter writes: a log record per span. */
  readonly info: (message: string, fields: Record<string, unknown>) => void;
  /** Keep recent spans for the DevTools waterfall (`whippet dev` only). */
  readonly devtools?: boolean;
  /** Field names to hide next to the built-in ones, from `logging.redact`. */
  readonly redact?: readonly string[];
  /** The lowest level of exported log records: `logging.level`, else `debug` in development, `info` in production. */
  readonly logLevel?: LogLevel;
  /** For tests: where exports are sent. */
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** For tests: how `@opentelemetry/api` is loaded when `otelApi` is on. */
  readonly otelApi?: { readonly load: ApiLoader };
}

/** How many spans the DevTools keep. */
export const RECENT_SPANS = 1000;
const recent: FinishedSpan[] = [];

/**
 * The spans of one trace that ended recently, in start order; for the DevTools waterfall.
 *
 * @example
 * ```ts
 * recentSpans("4bf92f3577b34da6a3ce929d0e0e4736").length;
 * ```
 */
export function recentSpans(traceId: string): FinishedSpan[] {
  return recent.filter((span) => span.traceId === traceId).sort((a, b) => a.startTime - b.startTime);
}

function keepRecent(span: FinishedSpan): void {
  recent.push(span);
  if (recent.length > RECENT_SPANS) recent.splice(0, recent.length - RECENT_SPANS);
}

/**
 * The resource of this process: the config's, plus the runtime, a unique instance id and the worker number.
 *
 * @example
 * ```ts
 * processResource({ "service.name": "shop" })["process.runtime.name"]; // "bun"
 * ```
 */
export function processResource(resource: Attributes, env = Bun.env): Attributes {
  return {
    "telemetry.sdk.name": "whippet-lang",
    "telemetry.sdk.language": "nodejs",
    "process.runtime.name": "bun",
    "process.runtime.version": Bun.version,
    "process.pid": process.pid,
    "service.instance.id": crypto.randomUUID(),
    ...(env.WHIPPET_WORKER_ID === undefined ? {} : { "whippet.worker.id": env.WHIPPET_WORKER_ID }),
    ...resource,
  };
}

let running: TelemetryRuntime | null = null;
/** Settles once the last stopped setup has unregistered its `@opentelemetry/api` bridge. */
let bridgeReleased: Promise<void> = Promise.resolve();

/**
 * Starts telemetry from a checked config; a running setup of an earlier plugin in this process is stopped first.
 * With `config` `null` only the DevTools recording runs (when asked), with no export.
 *
 * @example
 * ```ts
 * startTelemetry(telemetryConfig(options.telemetry, Bun.env), { warn, info });
 * ```
 */
export function startTelemetry(
  config: TelemetryConfig | null,
  options: StartTelemetryOptions,
): TelemetryRuntime | null {
  if (running !== null) void running.stop();
  running = null;
  if (config === null && options.devtools !== true) return null;
  for (const warning of config?.warnings ?? []) options.warn(warning);
  const resource = processResource(config?.resource ?? { "service.name": "whippet-app" });
  // One exporter per signal, sharing the batching, retries and backoff of `batchExporter`.
  const exporterFor = <T>(
    signal: SignalConfig,
    message: ProtoMessage,
    timeout: number,
    rest: Pick<BatchExporterOptions<T>, "encode"> & Partial<BatchExporterOptions<T>>,
  ): BatchExporter<T> =>
    batchExporter<T>({
      url: signal.url,
      headers: signal.headers,
      protocol: signal.protocol,
      compression: signal.compression,
      message,
      timeout,
      warn: options.warn,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      ...rest,
    });
  let spans: BatchExporter<FinishedSpan> | null = null;
  if (config?.exporter === "otlp") {
    spans = exporterFor<FinishedSpan>(config.signals.traces, TRACES_REQUEST, config.timeout, {
      encode: (items) => encodeSpans(items, resource),
    });
  }
  let logs: BatchExporter<ExportedLog> | null = null;
  if (config?.logs === true) {
    const logExporter = exporterFor<ExportedLog>(config.signals.logs, LOGS_REQUEST, config.timeout, {
      encode: (items) => encodeLogs(items, resource),
    });
    logs = logExporter;
    setLogTap({
      level: options.logLevel ?? "info",
      write(record) {
        logExporter.add(exportedLog(record, activeSpan()?.context));
      },
    });
    // Records emitted through `@opentelemetry/api` (decision 0858); only reached while the bridge is registered.
    setApiLogSink({
      level: options.logLevel ?? "info",
      isSecret: secretKeys(options.redact ?? []),
      write: (item) => {
        logExporter.add(item);
      },
    });
  }
  const toConsole = config?.exporter === "console";
  setPipeline({
    // The DevTools see every request of `whippet dev`; exports follow the configured rate.
    sampleRate: options.devtools === true ? 1 : (config?.sampleRate ?? 1),
    redact: options.redact ?? [],
    onEnd(span) {
      if (options.devtools === true) keepRecent(span);
      spans?.add(span);
      if (toConsole) {
        options.info(`span ${span.name}`, {
          traceId: span.traceId,
          spanId: span.spanId,
          parentSpanId: span.parentSpanId,
          ms: Math.round((span.endTime - span.startTime) * 1000) / 1000,
          status: span.status.code,
          attributes: span.attributes,
        });
      }
    },
  });
  setMetricsEnabled(config?.metrics ?? false);
  const restoreFetch = instrumentFetch();
  // `@opentelemetry/api` is imported only here, only when asked for (decision 0830).
  // A setup stopped just before (a reloaded plugin) unregisters first, or this one would find its globals taken.
  const otelApi =
    config?.otelApi === true
      ? bridgeReleased.then(() => registerOtelApi({ warn: options.warn, ...options.otelApi }))
      : null;
  let metrics: BatchExporter<number> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  if (config?.metricsExport === true) {
    // One item per export: the time it was asked for; the body is the totals collected then.
    let snapshot: Awaited<ReturnType<typeof collectMetrics>> = [];
    metrics = exporterFor<number>(config.signals.metrics, METRICS_REQUEST, config.timeout, {
      maxQueue: 4,
      maxBatch: 1,
      delay: 2 ** 30,
      encode: (times) => encodeMetrics(snapshot, resource, times[0] ?? Date.now()),
    });
    const exportNow = async (): Promise<void> => {
      snapshot = await collectMetrics();
      metrics?.add(Date.now());
      await metrics?.flush();
    };
    timer = setInterval(() => void exportNow(), config.interval);
    timer.unref();
    const stopMetrics = metrics;
    metrics = {
      ...stopMetrics,
      async shutdown() {
        await exportNow();
        await stopMetrics.shutdown();
      },
    };
  }
  const runtime: TelemetryRuntime = {
    async flush() {
      await otelApi;
      await Promise.all([spans?.flush(), logs?.flush()]);
    },
    async stop() {
      if (running === runtime) running = null;
      if (timer !== null) clearInterval(timer);
      // Everything up to the first `await` runs before a setup started right after this one (a reloaded plugin).
      setPipeline(null);
      setMetricsEnabled(false);
      if (logs !== null) {
        setLogTap(null);
        setApiLogSink(null);
      }
      restoreFetch();
      if (otelApi !== null) bridgeReleased = otelApi.then((unregister) => unregister?.());
      await Promise.all([bridgeReleased, spans?.shutdown(), metrics?.shutdown(), logs?.shutdown()]);
    },
  };
  running = runtime;
  return runtime;
}

/**
 * Sends the spans waiting in the running setup now; for scripts that exit right after their work, and tests.
 *
 * @example
 * ```ts
 * await importEverything();
 * await flushTelemetry();
 * ```
 */
export async function flushTelemetry(): Promise<void> {
  await running?.flush();
}

/**
 * Stops the running setup, sending what is waiting; for scripts and tests.
 *
 * @example
 * ```ts
 * afterEach(() => stopTelemetry());
 * ```
 */
export async function stopTelemetry(): Promise<void> {
  await running?.stop();
}
