/**
 * `whippet-lang/telemetry` (decisions 0720 to 0729): OpenTelemetry traces and metrics without an SDK. The framework
 * traces requests, loads, render, live actions, server routes, queries, `cached()`, jobs, emails and outgoing
 * `fetch` by itself once the `telemetry` option is set; this entry point is for an app's own spans and metrics.
 *
 * @example
 * ```ts
 * import { counter, span } from "whippet-lang/telemetry";
 *
 * const imports = counter("app.imports", { description: "Files imported" });
 *
 * export async function importFile(file: File) {
 *   return span("import file", { "app.file.size": file.size }, async () => {
 *     imports.add(1);
 *     return parse(await file.text());
 *   });
 * }
 * ```
 */
import { formatTraceparent } from "./context";
import { activeSpan, withSpan, type Attributes, type Span } from "./tracer";

export { counter, gauge, histogram, upDownCounter } from "./metrics";
export type { InstrumentOptions, MetricObservation, MetricSnapshot } from "./metrics";
export { SpanKind, activeSpan } from "./tracer";
export type { AttributeValue, Attributes, FinishedSpan, Span, SpanKindValue, SpanScope } from "./tracer";
export { extractContext, formatTraceparent, injectContext, parseTraceparent, parseTracestate } from "./context";
export type { SpanContext } from "./context";
export type { MetricsOptions, TelemetryOptions } from "./config";
export { flushTelemetry } from "./runtime";

/**
 * Runs `fn` in a span, a child of the current one (the request's, a job's). A throw marks the span failed and is
 * rethrown. While telemetry is off it only calls `fn`. Never put secrets or personal data in attributes.
 *
 * @example
 * ```ts
 * const total = await span("price cart", { "app.items": cart.length }, () => priceCart(cart));
 * ```
 */
export function span<T>(
  name: string,
  attributes: Attributes,
  fn: (span: Span | undefined) => T | Promise<T>,
): Promise<T> {
  return withSpan(name, { attributes }, fn);
}

/**
 * The `traceparent` header value of the current span, to pass the trace on to something `fetch` does not cover (a
 * message broker, a child process). `null` when nothing is traced.
 *
 * @example
 * ```ts
 * await broker.publish("orders", { order, traceparent: traceparent() });
 * ```
 */
export function traceparent(): string | null {
  const current = activeSpan();
  return current === undefined ? null : formatTraceparent(current.context);
}
