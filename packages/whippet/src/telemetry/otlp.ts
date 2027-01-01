/**
 * OTLP/HTTP JSON encoding (decision 0722) of `ExportTraceServiceRequest` and `ExportMetricsServiceRequest`, as the
 * OTLP specification maps protobuf to JSON: lowerCamelCase field names, trace and span ids as hex strings, enums
 * as numbers, 64-bit integers (times, counts) as decimal strings.
 */
import type { MetricSnapshot } from "./metrics";
import type { Attributes, FinishedSpan, SpanScope } from "./tracer";

/** The instrumentation scope of every span and metric. */
export const SCOPE = { name: "whippet-lang", version: "0.0.0" } as const;

/**
 * An OTLP `AnyValue`.
 *
 * @example
 * ```ts
 * const value: OtlpValue = { stringValue: "GET" };
 * ```
 */
export type OtlpValue =
  | { readonly stringValue: string }
  | { readonly boolValue: boolean }
  | { readonly intValue: string }
  | { readonly doubleValue: number }
  | { readonly arrayValue: { readonly values: readonly OtlpValue[] } }
  | { readonly kvlistValue: { readonly values: readonly OtlpKeyValue[] } }
  /** An empty value, for `null`. */
  | Readonly<Record<string, never>>;

/**
 * An OTLP `KeyValue`.
 *
 * @example
 * ```ts
 * const pair: OtlpKeyValue = { key: "service.name", value: { stringValue: "shop" } };
 * ```
 */
export interface OtlpKeyValue {
  readonly key: string;
  readonly value: OtlpValue;
}

function scalar(value: string | number | boolean): OtlpValue {
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { boolValue: value };
  return Number.isSafeInteger(value) ? { intValue: String(value) } : { doubleValue: value };
}

/**
 * Attributes as OTLP key-value pairs.
 *
 * @example
 * ```ts
 * keyValues({ "http.response.status_code": 200 }); // [{ key: "...", value: { intValue: "200" } }]
 * ```
 */
export function keyValues(attributes: Attributes): OtlpKeyValue[] {
  return Object.entries(attributes).map(([key, value]) => ({
    key,
    value: Array.isArray(value)
      ? { arrayValue: { values: value.map((item: string | number | boolean) => scalar(item)) } }
      : scalar(value as string | number | boolean), // Not an array here, so one of the scalar types.
  }));
}

/**
 * Milliseconds since the epoch as OTLP's nanoseconds, a decimal string, kept to the microsecond.
 *
 * @example
 * ```ts
 * nanos(1700000000000.5); // "1700000000000500000"
 * ```
 */
export function nanos(ms: number): string {
  return (BigInt(Math.round(ms * 1000)) * 1000n).toString();
}

const resourceOf = (resource: Attributes) => ({ attributes: keyValues(resource) });

/**
 * The body of `POST /v1/traces`.
 *
 * @example
 * ```ts
 * const body = JSON.stringify(encodeSpans(spans, { "service.name": "shop" }));
 * ```
 */
export function encodeSpans(spans: readonly FinishedSpan[], resource: Attributes) {
  return {
    resourceSpans: [
      {
        resource: resourceOf(resource),
        scopeSpans: byScope(spans).map(([scope, scoped]) => ({
          scope,
          spans: scoped.map((span) => ({
            traceId: span.traceId,
            spanId: span.spanId,
            ...(span.parentSpanId === null ? {} : { parentSpanId: span.parentSpanId }),
            ...(span.traceState === null ? {} : { traceState: span.traceState }),
            // W3C trace flags in the low byte: these spans are sampled.
            flags: 1,
            name: span.name,
            kind: span.kind,
            startTimeUnixNano: nanos(span.startTime),
            endTimeUnixNano: nanos(span.endTime),
            attributes: keyValues(span.attributes),
            events: span.events.map((event) => ({
              timeUnixNano: nanos(event.time),
              name: event.name,
              attributes: keyValues(event.attributes),
            })),
            links: span.links.map((link) => ({
              traceId: link.context.traceId,
              spanId: link.context.spanId,
              ...(link.context.traceState === null ? {} : { traceState: link.context.traceState }),
              flags: link.context.sampled ? 1 : 0,
              attributes: keyValues(link.attributes),
            })),
            status: span.status.message === undefined ? { code: span.status.code } : span.status,
          })),
        })),
      },
    ],
  };
}

/**
 * Spans, metrics or log records grouped by instrumentation scope, Whippet's own first: a library recording through
 * `@opentelemetry/api` keeps its name and version (decisions 0831 and 0855).
 *
 * @example
 * ```ts
 * byScope(spans).map(([scope, scoped]) => ({ scope, spans: scoped }));
 * ```
 */
export function byScope<T extends { readonly scope?: SpanScope | undefined }>(items: readonly T[]): [SpanScope, T[]][] {
  const groups = new Map<string, [SpanScope, T[]]>([["", [SCOPE, []]]]);
  for (const item of items) {
    const key = item.scope === undefined ? "" : `${item.scope.name}\n${item.scope.version ?? ""}`;
    let group = groups.get(key);
    if (group === undefined) {
      group = [item.scope ?? SCOPE, []];
      groups.set(key, group);
    }
    group[1].push(item);
  }
  return [...groups.values()].filter(([, scoped]) => scoped.length > 0);
}

/** OTLP's `AGGREGATION_TEMPORALITY_CUMULATIVE`. */
const CUMULATIVE = 2;

function metricOf(metric: MetricSnapshot, time: string) {
  const start = nanos(metric.start);
  const base = { name: metric.name, description: metric.description, unit: metric.unit };
  const numberPoints = () =>
    metric.points.flatMap((point) =>
      "value" in point
        ? [
            {
              attributes: keyValues(point.attributes),
              startTimeUnixNano: start,
              timeUnixNano: time,
              ...(Number.isSafeInteger(point.value) ? { asInt: String(point.value) } : { asDouble: point.value }),
            },
          ]
        : [],
    );
  switch (metric.kind) {
    case "counter":
    case "updown":
      return {
        ...base,
        sum: { dataPoints: numberPoints(), aggregationTemporality: CUMULATIVE, isMonotonic: metric.kind === "counter" },
      };
    case "gauge":
      return { ...base, gauge: { dataPoints: numberPoints() } };
    case "histogram":
      return {
        ...base,
        histogram: {
          aggregationTemporality: CUMULATIVE,
          dataPoints: metric.points.flatMap((point) =>
            "buckets" in point
              ? [
                  {
                    attributes: keyValues(point.attributes),
                    startTimeUnixNano: start,
                    timeUnixNano: time,
                    count: String(point.count),
                    sum: point.sum,
                    bucketCounts: point.buckets.map(String),
                    explicitBounds: metric.bounds ?? [],
                    ...(point.count > 0 ? { min: point.min, max: point.max } : {}),
                  },
                ]
              : [],
          ),
        },
      };
  }
}

/**
 * The body of `POST /v1/metrics`: cumulative sums and histograms, gauges as observed now.
 *
 * @example
 * ```ts
 * const body = JSON.stringify(encodeMetrics(await collectMetrics(), resource, Date.now()));
 * ```
 */
export function encodeMetrics(metrics: readonly MetricSnapshot[], resource: Attributes, at: number) {
  const time = nanos(at);
  return {
    resourceMetrics: [
      {
        resource: resourceOf(resource),
        scopeMetrics: byScope(metrics).map(([scope, scoped]) => ({
          scope,
          metrics: scoped.map((metric) => metricOf(metric, time)),
        })),
      },
    ],
  };
}
