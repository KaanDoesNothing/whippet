/**
 * The field tables of the OTLP messages Whippet sends as protobuf (decision 0760), from opentelemetry-proto's
 * `trace.proto`, `metrics.proto`, `logs.proto`, `common.proto`, `resource.proto` and the collector services. Only
 * the fields Whippet fills are listed; names are the OTLP/JSON names of `otlp.ts`.
 */
import { encodeMessage, type ProtoMessage } from "./protobuf";

const ANY_VALUE: ProtoMessage = [
  { name: "stringValue", number: 1, kind: "string", presence: true },
  { name: "boolValue", number: 2, kind: "bool", presence: true },
  { name: "intValue", number: 3, kind: "int64", presence: true },
  { name: "doubleValue", number: 4, kind: "double", presence: true },
  { name: "arrayValue", number: 5, kind: "message", message: () => ARRAY_VALUE },
  { name: "kvlistValue", number: 6, kind: "message", message: () => KEY_VALUE_LIST },
];
const KEY_VALUE: ProtoMessage = [
  { name: "key", number: 1, kind: "string" },
  { name: "value", number: 2, kind: "message", message: () => ANY_VALUE },
];
const ARRAY_VALUE: ProtoMessage = [
  { name: "values", number: 1, kind: "message", repeated: true, message: () => ANY_VALUE },
];
const KEY_VALUE_LIST: ProtoMessage = [
  { name: "values", number: 1, kind: "message", repeated: true, message: () => KEY_VALUE },
];
const attributes = (number: number) =>
  ({ name: "attributes", number, kind: "message", repeated: true, message: () => KEY_VALUE }) as const;

const RESOURCE: ProtoMessage = [attributes(1)];
const SCOPE: ProtoMessage = [
  { name: "name", number: 1, kind: "string" },
  { name: "version", number: 2, kind: "string" },
];

const EVENT: ProtoMessage = [
  { name: "timeUnixNano", number: 1, kind: "fixed64" },
  { name: "name", number: 2, kind: "string" },
  attributes(3),
];
const LINK: ProtoMessage = [
  { name: "traceId", number: 1, kind: "hex" },
  { name: "spanId", number: 2, kind: "hex" },
  { name: "traceState", number: 3, kind: "string" },
  attributes(4),
  { name: "flags", number: 6, kind: "fixed32" },
];
const STATUS: ProtoMessage = [
  { name: "message", number: 2, kind: "string" },
  { name: "code", number: 3, kind: "enum" },
];
const SPAN: ProtoMessage = [
  { name: "traceId", number: 1, kind: "hex" },
  { name: "spanId", number: 2, kind: "hex" },
  { name: "traceState", number: 3, kind: "string" },
  { name: "parentSpanId", number: 4, kind: "hex" },
  { name: "name", number: 5, kind: "string" },
  { name: "kind", number: 6, kind: "enum" },
  { name: "startTimeUnixNano", number: 7, kind: "fixed64" },
  { name: "endTimeUnixNano", number: 8, kind: "fixed64" },
  attributes(9),
  { name: "events", number: 11, kind: "message", repeated: true, message: () => EVENT },
  { name: "links", number: 13, kind: "message", repeated: true, message: () => LINK },
  { name: "status", number: 15, kind: "message", message: () => STATUS },
  { name: "flags", number: 16, kind: "fixed32" },
];
const SCOPE_SPANS: ProtoMessage = [
  { name: "scope", number: 1, kind: "message", message: () => SCOPE },
  { name: "spans", number: 2, kind: "message", repeated: true, message: () => SPAN },
];
const RESOURCE_SPANS: ProtoMessage = [
  { name: "resource", number: 1, kind: "message", message: () => RESOURCE },
  { name: "scopeSpans", number: 2, kind: "message", repeated: true, message: () => SCOPE_SPANS },
];

/**
 * `ExportTraceServiceRequest`.
 *
 * @example
 * ```ts
 * encodeMessage(TRACES_REQUEST, encodeSpans(spans, resource));
 * ```
 */
export const TRACES_REQUEST: ProtoMessage = [
  { name: "resourceSpans", number: 1, kind: "message", repeated: true, message: () => RESOURCE_SPANS },
];

const NUMBER_POINT: ProtoMessage = [
  { name: "startTimeUnixNano", number: 2, kind: "fixed64" },
  { name: "timeUnixNano", number: 3, kind: "fixed64" },
  { name: "asDouble", number: 4, kind: "double", presence: true },
  { name: "asInt", number: 6, kind: "sfixed64", presence: true },
  attributes(7),
];
const HISTOGRAM_POINT: ProtoMessage = [
  { name: "startTimeUnixNano", number: 2, kind: "fixed64" },
  { name: "timeUnixNano", number: 3, kind: "fixed64" },
  { name: "count", number: 4, kind: "fixed64" },
  { name: "sum", number: 5, kind: "double", presence: true },
  { name: "bucketCounts", number: 6, kind: "fixed64", repeated: true, packed: true },
  { name: "explicitBounds", number: 7, kind: "double", repeated: true, packed: true },
  attributes(9),
  { name: "min", number: 11, kind: "double", presence: true },
  { name: "max", number: 12, kind: "double", presence: true },
];
const GAUGE: ProtoMessage = [
  { name: "dataPoints", number: 1, kind: "message", repeated: true, message: () => NUMBER_POINT },
];
const SUM: ProtoMessage = [
  { name: "dataPoints", number: 1, kind: "message", repeated: true, message: () => NUMBER_POINT },
  { name: "aggregationTemporality", number: 2, kind: "enum" },
  { name: "isMonotonic", number: 3, kind: "bool" },
];
const HISTOGRAM: ProtoMessage = [
  { name: "dataPoints", number: 1, kind: "message", repeated: true, message: () => HISTOGRAM_POINT },
  { name: "aggregationTemporality", number: 2, kind: "enum" },
];
const METRIC: ProtoMessage = [
  { name: "name", number: 1, kind: "string" },
  { name: "description", number: 2, kind: "string" },
  { name: "unit", number: 3, kind: "string" },
  { name: "gauge", number: 5, kind: "message", message: () => GAUGE },
  { name: "sum", number: 7, kind: "message", message: () => SUM },
  { name: "histogram", number: 9, kind: "message", message: () => HISTOGRAM },
];
const SCOPE_METRICS: ProtoMessage = [
  { name: "scope", number: 1, kind: "message", message: () => SCOPE },
  { name: "metrics", number: 2, kind: "message", repeated: true, message: () => METRIC },
];
const RESOURCE_METRICS: ProtoMessage = [
  { name: "resource", number: 1, kind: "message", message: () => RESOURCE },
  { name: "scopeMetrics", number: 2, kind: "message", repeated: true, message: () => SCOPE_METRICS },
];

/**
 * `ExportMetricsServiceRequest`.
 *
 * @example
 * ```ts
 * encodeMessage(METRICS_REQUEST, encodeMetrics(snapshots, resource, Date.now()));
 * ```
 */
export const METRICS_REQUEST: ProtoMessage = [
  { name: "resourceMetrics", number: 1, kind: "message", repeated: true, message: () => RESOURCE_METRICS },
];

const LOG_RECORD: ProtoMessage = [
  { name: "timeUnixNano", number: 1, kind: "fixed64" },
  { name: "severityNumber", number: 2, kind: "enum" },
  { name: "severityText", number: 3, kind: "string" },
  { name: "body", number: 5, kind: "message", message: () => ANY_VALUE },
  attributes(6),
  { name: "flags", number: 8, kind: "fixed32" },
  { name: "traceId", number: 9, kind: "hex" },
  { name: "spanId", number: 10, kind: "hex" },
  { name: "observedTimeUnixNano", number: 11, kind: "fixed64" },
  { name: "eventName", number: 12, kind: "string" },
];
const SCOPE_LOGS: ProtoMessage = [
  { name: "scope", number: 1, kind: "message", message: () => SCOPE },
  { name: "logRecords", number: 2, kind: "message", repeated: true, message: () => LOG_RECORD },
];
const RESOURCE_LOGS: ProtoMessage = [
  { name: "resource", number: 1, kind: "message", message: () => RESOURCE },
  { name: "scopeLogs", number: 2, kind: "message", repeated: true, message: () => SCOPE_LOGS },
];

/**
 * `ExportLogsServiceRequest`.
 *
 * @example
 * ```ts
 * encodeMessage(LOGS_REQUEST, encodeLogs(records, resource));
 * ```
 */
export const LOGS_REQUEST: ProtoMessage = [
  { name: "resourceLogs", number: 1, kind: "message", repeated: true, message: () => RESOURCE_LOGS },
];

/**
 * The OTLP/HTTP encodings.
 *
 * @example
 * ```ts
 * const protocol: OtlpProtocol = "http/protobuf";
 * ```
 */
export type OtlpProtocol = "http/json" | "http/protobuf";

/**
 * A request body in the chosen encoding, with its content type.
 *
 * @example
 * ```ts
 * const { body, contentType } = otlpBody("http/protobuf", TRACES_REQUEST, encodeSpans(spans, resource));
 * ```
 */
export function otlpBody(
  protocol: OtlpProtocol,
  message: ProtoMessage,
  value: unknown,
): { readonly body: string | Uint8Array<ArrayBuffer>; readonly contentType: string } {
  return protocol === "http/protobuf"
    ? { body: encodeMessage(message, value), contentType: "application/x-protobuf" }
    : { body: JSON.stringify(value), contentType: "application/json" };
}
