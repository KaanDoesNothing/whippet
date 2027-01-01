/**
 * The OpenTelemetry logs signal (decision 0761): records of `log` and `ctx.log`, already redacted by the logger,
 * become OTLP log records with a severity, the message as the body, the fields as attributes, and the trace and
 * span of the code that logged.
 */
import type { LogLevel, LogRecord } from "../log/logger";
import type { SpanContext } from "./context";
import { byScope, keyValues, nanos, type OtlpKeyValue, type OtlpValue } from "./otlp";
import type { Attributes, SpanScope } from "./tracer";

/**
 * A log record waiting for export.
 *
 * @example
 * ```ts
 * const item: ExportedLog = exportedLog(record, activeSpan()?.context);
 * ```
 */
export interface ExportedLog {
  /** When it was logged, in ms since the epoch. */
  readonly time: number;
  /** When the exporter saw it, in ms since the epoch. */
  readonly observed: number;
  readonly level: LogLevel;
  readonly message: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly traceId: string | null;
  readonly spanId: string | null;
  readonly sampled: boolean;
  /** A record emitted through `@opentelemetry/api` (decision 0858): its library, severity, body and event name. */
  readonly api?: {
    readonly scope: SpanScope;
    readonly severity: number;
    readonly severityText?: string;
    readonly body: unknown;
    readonly eventName?: string;
  };
}

/**
 * OTLP severity numbers of the logger's levels, from the logs data model.
 *
 * @example
 * ```ts
 * SEVERITY.warn; // 13
 * ```
 */
export const SEVERITY: Readonly<Record<LogLevel, number>> = { debug: 5, info: 9, warn: 13, error: 17 };

const TRACE_ID = /^[0-9a-f]{32}$/;
const SPAN_ID = /^[0-9a-f]{16}$/;
const MAX_DEPTH = 8;

/**
 * A JSON-safe value as an OTLP `AnyValue`: objects become key-value lists, `null` an empty value.
 *
 * @example
 * ```ts
 * anyValue({ id: 7 }); // { kvlistValue: { values: [{ key: "id", value: { intValue: "7" } }] } }
 * ```
 */
export function anyValue(value: unknown, depth = 0): OtlpValue {
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { boolValue: value };
  if (typeof value === "number") {
    return Number.isSafeInteger(value) ? { intValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === "bigint") return { stringValue: value.toString() };
  if (value === null || value === undefined || typeof value !== "object") return {};
  if (depth >= MAX_DEPTH) return { stringValue: "[nested]" };
  if (Array.isArray(value)) return { arrayValue: { values: value.map((item) => anyValue(item, depth + 1)) } };
  return { kvlistValue: { values: pairs(value, depth + 1) } };
}

function pairs(value: object, depth: number): OtlpKeyValue[] {
  return Object.entries(value).map(([key, item]) => ({ key, value: anyValue(item, depth) }));
}

/**
 * Turns a logged record into an exported one. The trace comes from the `traceId` and `spanId` fields `ctx.log`
 * binds, else from the span current where `log` was called; an `error` field becomes the `exception.*`
 * attributes of the semantic conventions.
 *
 * @example
 * ```ts
 * exportedLog({ time, level: "info", message: "signed in", fields: { userId: 7 } }, undefined);
 * ```
 */
export function exportedLog(record: LogRecord, active: SpanContext | undefined, observed = Date.now()): ExportedLog {
  const { traceId, spanId, error, ...rest } = record.fields;
  const attributes: Record<string, unknown> = { ...rest };
  if (record.requestId !== undefined) attributes["whippet.request_id"] = record.requestId;
  if (typeof error === "object" && error !== null && !Array.isArray(error) && "message" in error) {
    const name: unknown = Reflect.get(error, "name");
    const message: unknown = Reflect.get(error, "message");
    const stack: unknown = Reflect.get(error, "stack");
    if (typeof name === "string") attributes["exception.type"] = name;
    if (typeof message === "string") attributes["exception.message"] = message;
    if (typeof stack === "string") attributes["exception.stacktrace"] = stack;
  } else if (error !== undefined) {
    attributes.error = error;
  }
  const bound = typeof traceId === "string" && TRACE_ID.test(traceId) && typeof spanId === "string";
  const ids =
    bound && SPAN_ID.test(spanId)
      ? { traceId, spanId, sampled: active?.traceId === traceId ? active.sampled : true }
      : active === undefined
        ? { traceId: null, spanId: null, sampled: false }
        : { traceId: active.traceId, spanId: active.spanId, sampled: active.sampled };
  const time = Date.parse(record.time);
  return {
    time: Number.isNaN(time) ? observed : time,
    observed,
    level: record.level,
    message: record.message,
    attributes,
    ...ids,
  };
}

/**
 * The body of `POST /v1/logs`.
 *
 * @example
 * ```ts
 * const body = JSON.stringify(encodeLogs(items, { "service.name": "shop" }));
 * ```
 */
export function encodeLogs(items: readonly ExportedLog[], resource: Attributes) {
  return {
    resourceLogs: [
      {
        resource: { attributes: keyValues(resource) },
        scopeLogs: byScope(items.map((item) => ({ item, scope: item.api?.scope }))).map(([scope, scoped]) => ({
          scope,
          logRecords: scoped.map(({ item }) => ({
            timeUnixNano: nanos(item.time),
            observedTimeUnixNano: nanos(item.observed),
            ...(item.api === undefined
              ? {
                  severityNumber: SEVERITY[item.level],
                  severityText: item.level.toUpperCase(),
                  body: { stringValue: item.message },
                }
              : {
                  severityNumber: item.api.severity,
                  ...(item.api.severityText === undefined ? {} : { severityText: item.api.severityText }),
                  ...(item.api.body === undefined ? {} : { body: anyValue(item.api.body) }),
                  ...(item.api.eventName === undefined ? {} : { eventName: item.api.eventName }),
                }),
            attributes: pairs(item.attributes, 1),
            ...(item.traceId === null || item.spanId === null
              ? {}
              : { traceId: item.traceId, spanId: item.spanId, flags: item.sampled ? 1 : 0 }),
          })),
        })),
      },
    ],
  };
}
