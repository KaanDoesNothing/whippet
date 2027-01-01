/**
 * The logger provider of the `@opentelemetry/api` bridge (decision 0858): records a library emits through the API's
 * logs signal (`logs.getLogger`, in the package since 1.10) join Whippet's OTLP log export under the library's
 * scope, with the trace of the context they were emitted in, and with the same redaction as `log` records.
 */
import { redact } from "../log/redact";
import { SEVERITY, type ExportedLog } from "./logs";
import { exceptionAttributes, millisOf, type OtelBridge } from "./otel-bridge";
import type { SpanScope } from "./tracer";
import type { OtelException, OtelLogRecord, OtelLogger, OtelLoggerProvider } from "./otel-types";
import type { LogLevel } from "../log/logger";

/**
 * Where records go: the OTLP log exporter, from a lowest level up, hiding the same keys as the logger.
 *
 * @example
 * ```ts
 * setApiLogSink({ level: "info", isSecret: secretKeys(), write: (item) => exporter.add(item) });
 * ```
 */
export interface ApiLogSink {
  readonly level: LogLevel;
  readonly isSecret: (key: string) => boolean;
  readonly write: (item: ExportedLog) => void;
}

let sink: ApiLogSink | null = null;

/**
 * Sets (or with `null` removes) where records emitted through the API go; the telemetry runtime calls it when it
 * exports logs. Without a sink, loggers report `enabled()` false and drop what they get.
 *
 * @example
 * ```ts
 * setApiLogSink(null);
 * ```
 */
export function setApiLogSink(next: ApiLogSink | null): void {
  sink = next;
}

/**
 * The logger's level of a severity number, for the exported record's level field: 17 and up is `error`, 13 `warn`,
 * 9 `info`, below that `debug`.
 *
 * @example
 * ```ts
 * levelOf(13); // "warn"
 * ```
 */
export function levelOf(severity: number): LogLevel {
  if (severity >= SEVERITY.error) return "error";
  if (severity >= SEVERITY.warn) return "warn";
  if (severity >= SEVERITY.info) return "info";
  return "debug";
}

const isException = (value: unknown): value is OtelException =>
  typeof value === "string" || (typeof value === "object" && value !== null);

/**
 * Makes the logger provider for a bridge; one per copy of the API, like the tracer and meter providers.
 *
 * @example
 * ```ts
 * api.logs?.setGlobalLoggerProvider(createLoggerProvider(bridge));
 * ```
 */
export function createLoggerProvider(bridge: Pick<OtelBridge, "spanContextOf">): OtelLoggerProvider {
  function logger(scope: SpanScope): OtelLogger {
    // An unspecified severity (0) is kept, as the SDK does: it cannot be compared with a level.
    const passes = (current: ApiLogSink, severity: number | undefined): boolean =>
      severity === undefined || severity === 0 || severity >= SEVERITY[current.level];
    return {
      enabled: (options) => sink !== null && passes(sink, options?.severityNumber),
      emit(record: OtelLogRecord) {
        const current = sink;
        if (current === null || !passes(current, record.severityNumber)) return;
        const severity = record.severityNumber ?? 0;
        const attributes: Record<string, unknown> = {
          ...(record.exception !== undefined && isException(record.exception)
            ? (exceptionAttributes(record.exception) ?? {})
            : {}),
          ...record.attributes,
        };
        const span = bridge.spanContextOf(record.context);
        const observed = record.observedTimestamp === undefined ? Date.now() : millisOf(record.observedTimestamp);
        const body = record.body instanceof Uint8Array ? Buffer.from(record.body).toString("base64") : record.body;
        current.write({
          time: record.timestamp === undefined ? observed : millisOf(record.timestamp),
          observed,
          level: levelOf(severity),
          message: "",
          // The same keys are hidden as in `log` records (`logging.redact`); credentials in text are removed.
          attributes: redact(attributes, current.isSecret) as Record<string, unknown>, // An object in, an object out.
          traceId: span?.traceId ?? null,
          spanId: span?.spanId ?? null,
          sampled: span?.sampled ?? false,
          api: {
            scope,
            severity,
            ...(record.severityText === undefined ? {} : { severityText: record.severityText }),
            body: redact(body, current.isSecret),
            ...(record.eventName === undefined || record.eventName === "" ? {} : { eventName: record.eventName }),
          },
        });
      },
    };
  }
  const loggers = new Map<string, OtelLogger>();
  return {
    getLogger(name, version) {
      const scoped = name === "" ? "unknown" : name;
      const key = `${scoped}\n${version ?? ""}`;
      let found = loggers.get(key);
      if (found === undefined) {
        found = logger(version === undefined || version === "" ? { name: scoped } : { name: scoped, version });
        loggers.set(key, found);
      }
      return found;
    },
  };
}
