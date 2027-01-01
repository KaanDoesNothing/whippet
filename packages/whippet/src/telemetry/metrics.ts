/**
 * Metrics (decision 0725): counters, up-down counters, histograms and observed gauges, kept in memory with
 * cumulative totals, read by the Prometheus endpoint and the OTLP metrics exporter. Every instrument keeps at most
 * 2000 attribute sets; later ones are counted under `otel.metric.overflow=true`, as the OpenTelemetry metrics SDK
 * specification's cardinality limit does, so a route or label explosion cannot grow memory without bound.
 */
import type { Attributes, SpanScope } from "./tracer";

/**
 * The kind of an instrument.
 *
 * @example
 * ```ts
 * const kind: InstrumentKind = "histogram";
 * ```
 */
export type InstrumentKind = "counter" | "updown" | "histogram" | "gauge";

/**
 * One point of a metric: a value, or a histogram's buckets.
 *
 * @example
 * ```ts
 * const point: MetricPoint = { attributes: { "http.route": "/" }, value: 3 };
 * ```
 */
export type MetricPoint =
  | { readonly attributes: Attributes; readonly value: number }
  | {
      readonly attributes: Attributes;
      readonly count: number;
      readonly sum: number;
      readonly min: number;
      readonly max: number;
      /** Counts per bucket (not cumulative), one more than `bounds`. */
      readonly buckets: readonly number[];
    };

/**
 * A metric as collected: JSON-safe, so workers can send it to the supervisor (decision 0727).
 *
 * @example
 * ```ts
 * const snapshots: MetricSnapshot[] = await collectMetrics();
 * ```
 */
export interface MetricSnapshot {
  readonly name: string;
  readonly description: string;
  readonly unit: string;
  readonly kind: InstrumentKind;
  /** Histogram bucket upper bounds. */
  readonly bounds?: readonly number[];
  /** When the totals started, in ms since the epoch. */
  readonly start: number;
  readonly points: readonly MetricPoint[];
  /** The library that made it through `@opentelemetry/api` (decision 0855); Whippet's own and the app's have none. */
  readonly scope?: SpanScope;
}

/**
 * Options of an instrument.
 *
 * @example
 * ```ts
 * const options: InstrumentOptions = { description: "Requests in flight", unit: "{request}" };
 * ```
 */
export interface InstrumentOptions {
  readonly description?: string;
  /** UCUM unit: `s`, `By`, `{request}`. */
  readonly unit?: string;
}

interface HistogramSeries {
  count: number;
  sum: number;
  min: number;
  max: number;
  readonly buckets: number[];
}

/**
 * Reads a callback instrument. `round` is one object per collection, so callbacks shared by several instruments
 * (the API's batch callbacks) run once per collection.
 */
type Observe = (round: object) => MetricObservation[] | Promise<MetricObservation[]>;

interface Instrument {
  readonly name: string;
  readonly scope: SpanScope | undefined;
  readonly description: string;
  readonly unit: string;
  readonly kind: InstrumentKind;
  readonly bounds: readonly number[];
  readonly series: Map<string, { readonly attributes: Attributes; value: number; histogram: HistogramSeries | null }>;
  readonly observe: Observe | null;
}

/**
 * What a gauge's callback reports.
 *
 * @example
 * ```ts
 * const observation: MetricObservation = { value: 12, attributes: { state: "waiting" } };
 * ```
 */
export interface MetricObservation {
  readonly value: number;
  readonly attributes?: Attributes;
}

/** Most attribute sets one instrument keeps. */
export const MAX_SERIES = 2000;
const OVERFLOW: Attributes = { "otel.metric.overflow": true };

/** Seconds; the buckets OpenTelemetry's HTTP semantic conventions advise for `http.server.request.duration`. */
export const DURATION_BUCKETS: readonly number[] = [
  0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10,
];

const instruments = new Map<string, Instrument>();
let started = Date.now();
let enabled = false;
let generation = 0;

/**
 * Turns the framework's own metrics on or off; the plugin calls it from the `telemetry` option. Instruments an app
 * makes itself record either way.
 *
 * @example
 * ```ts
 * setMetricsEnabled(true);
 * ```
 */
export function setMetricsEnabled(on: boolean): void {
  enabled = on;
}

/**
 * Whether the framework records its own metrics (requests, jobs, cache, queries).
 *
 * @example
 * ```ts
 * if (metricsOn()) requests.add(1);
 * ```
 */
export function metricsOn(): boolean {
  return enabled;
}

const keyOf = (attributes: Attributes): string =>
  JSON.stringify(
    Object.keys(attributes)
      .sort()
      .map((key) => [key, attributes[key]]),
  );

// A library's instruments are kept apart from the app's and from other libraries' of the same name.
const keyFor = (name: string, scope: SpanScope | undefined): string =>
  scope === undefined ? name : `${scope.name}\n${scope.version ?? ""}\n${name}`;

function instrument(
  name: string,
  kind: InstrumentKind,
  options: InstrumentOptions,
  extra: {
    readonly bounds?: readonly number[];
    readonly observe?: Instrument["observe"];
    readonly scope?: SpanScope;
  } = {},
): Instrument {
  const key = keyFor(name, extra.scope);
  const existing = instruments.get(key);
  if (existing !== undefined) {
    if (existing.kind !== kind) throw new TypeError(`The metric ${name} is already a ${existing.kind}, not a ${kind}.`);
    return existing;
  }
  const created: Instrument = {
    name,
    scope: extra.scope,
    description: options.description ?? "",
    unit: options.unit ?? "",
    kind,
    bounds: extra.bounds ?? [],
    series: new Map(),
    observe: extra.observe ?? null,
  };
  instruments.set(key, created);
  return created;
}

function seriesOf(target: Instrument, attributes: Attributes) {
  const key = keyOf(attributes);
  let found = target.series.get(key);
  if (found !== undefined) return found;
  // The overflow series itself may be added past the limit: one more, never more.
  if (target.series.size >= MAX_SERIES && attributes !== OVERFLOW) return seriesOf(target, OVERFLOW);
  found = {
    attributes,
    value: 0,
    histogram:
      target.kind === "histogram"
        ? {
            count: 0,
            sum: 0,
            min: Infinity,
            max: -Infinity,
            buckets: new Array<number>(target.bounds.length + 1).fill(0),
          }
        : null,
  };
  target.series.set(key, found);
  return found;
}

/**
 * A counter: only goes up. Exposed to Prometheus with `_total`.
 *
 * @example
 * ```ts
 * const signups = counter("app.signups", { description: "Accounts created" });
 * signups.add(1, { plan: "free" });
 * ```
 */
export function counter(
  name: string,
  options: InstrumentOptions = {},
): { add(value: number, attributes?: Attributes): void } {
  const target = instrument(name, "counter", options);
  return {
    add(value, attributes = {}) {
      if (value >= 0) seriesOf(target, attributes).value += value;
    },
  };
}

/**
 * An up-down counter, such as requests in flight.
 *
 * @example
 * ```ts
 * const open = upDownCounter("app.open_files");
 * open.add(1);
 * open.add(-1);
 * ```
 */
export function upDownCounter(
  name: string,
  options: InstrumentOptions = {},
): { add(value: number, attributes?: Attributes): void } {
  const target = instrument(name, "updown", options);
  return {
    add(value, attributes = {}) {
      seriesOf(target, attributes).value += value;
    },
  };
}

/**
 * A histogram with explicit bucket bounds (seconds by default, from OpenTelemetry's HTTP conventions).
 *
 * @example
 * ```ts
 * const took = histogram("app.import.duration", { unit: "s" });
 * took.record(0.42, { source: "csv" });
 * ```
 */
export function histogram(
  name: string,
  options: InstrumentOptions & { readonly bounds?: readonly number[] } = {},
): { record(value: number, attributes?: Attributes): void } {
  const target = instrument(name, "histogram", options, { bounds: options.bounds ?? DURATION_BUCKETS });
  return {
    record(value, attributes = {}) {
      recordIn(target, value, attributes);
    },
  };
}

function recordIn(target: Instrument, value: number, attributes: Attributes): void {
  const series = seriesOf(target, attributes).histogram;
  if (series === null || Number.isNaN(value)) return;
  series.count += 1;
  series.sum += value;
  series.min = Math.min(series.min, value);
  series.max = Math.max(series.max, value);
  let index = target.bounds.findIndex((bound) => value <= bound);
  if (index < 0) index = target.bounds.length;
  series.buckets[index] = (series.buckets[index] ?? 0) + 1;
}

/**
 * Options of {@link scopedInstrument}.
 *
 * @example
 * ```ts
 * const options: ScopedInstrumentOptions = { scope: { name: "shop-lib", version: "2.0.0" }, unit: "ms" };
 * ```
 */
export interface ScopedInstrumentOptions extends InstrumentOptions {
  readonly scope: SpanScope;
  /** Histogram bucket upper bounds. */
  readonly bounds?: readonly number[];
  /** For a callback instrument: read at every collection. */
  readonly observe?: Observe;
}

/**
 * An instrument of a library's instrumentation scope, for the `@opentelemetry/api` bridge (decision 0855). The
 * returned function adds to a counter or up-down counter, records into a histogram, or sets a gauge's value (the
 * API's synchronous gauge keeps the last value per attribute set). Throws a `TypeError` when the scope already has
 * an instrument of that name and another kind.
 *
 * @example
 * ```ts
 * const add = scopedInstrument("orders.placed", "counter", { scope: { name: "shop-lib" } });
 * add(1, { "app.plan": "free" });
 * ```
 */
export function scopedInstrument(
  name: string,
  kind: InstrumentKind,
  options: ScopedInstrumentOptions,
): (value: number, attributes: Attributes) => void {
  const make = (): Instrument =>
    instrument(name, kind, options, {
      scope: options.scope,
      ...(options.bounds === undefined ? {} : { bounds: options.bounds }),
      ...(options.observe === undefined ? {} : { observe: options.observe }),
    });
  let target = make();
  let made = generation;
  return (value, attributes) => {
    // A library keeps its instrument for the life of the process; after `resetMetrics` (tests) it starts again.
    if (made !== generation) {
      target = make();
      made = generation;
    }
    if (kind === "histogram") recordIn(target, value, attributes);
    else if (kind === "gauge") seriesOf(target, attributes).value = value;
    else if (kind === "updown" || value >= 0) seriesOf(target, attributes).value += value;
  };
}

/**
 * A gauge read when metrics are collected, such as the depth of a queue. A callback that throws reports nothing.
 *
 * @example
 * ```ts
 * gauge("app.queue.depth", {}, async () => [{ value: await queueDepth() }]);
 * ```
 */
export function gauge(
  name: string,
  options: InstrumentOptions,
  observe: () => MetricObservation[] | Promise<MetricObservation[]>,
): void {
  const existing = instruments.get(name);
  // A second plugin in the same process (tests) replaces the callback with its own.
  if (existing !== undefined) instruments.delete(name);
  instrument(name, "gauge", options, { observe });
}

/**
 * Reads every instrument: totals since the start, and each gauge's callback now.
 *
 * @example
 * ```ts
 * const text = prometheusText([{ labels: {}, metrics: await collectMetrics() }]);
 * ```
 */
export async function collectMetrics(): Promise<MetricSnapshot[]> {
  const out: MetricSnapshot[] = [];
  const round = {};
  for (const target of instruments.values()) {
    let points: MetricPoint[];
    if (target.observe !== null) {
      try {
        points = (await target.observe(round)).map((observation) => ({
          attributes: observation.attributes ?? {},
          value: observation.value,
        }));
      } catch {
        points = [];
      }
    } else {
      points = [...target.series.values()].map((series) =>
        series.histogram === null
          ? { attributes: series.attributes, value: series.value }
          : {
              attributes: series.attributes,
              count: series.histogram.count,
              sum: series.histogram.sum,
              min: series.histogram.min,
              max: series.histogram.max,
              buckets: [...series.histogram.buckets],
            },
      );
    }
    out.push({
      name: target.name,
      description: target.description,
      unit: target.unit,
      kind: target.kind,
      ...(target.kind === "histogram" ? { bounds: target.bounds } : {}),
      start: started,
      points,
      ...(target.scope === undefined ? {} : { scope: target.scope }),
    });
  }
  return out;
}

/**
 * Forgets every instrument and total; for tests.
 *
 * @example
 * ```ts
 * afterEach(() => resetMetrics());
 * ```
 */
export function resetMetrics(): void {
  instruments.clear();
  started = Date.now();
  generation += 1;
}

/**
 * Changes on every {@link resetMetrics}, so a late correction (a request collected without its end reported)
 * never lands on totals that started after it was counted.
 *
 * @example
 * ```ts
 * const at = metricsGeneration();
 * ```
 */
export function metricsGeneration(): number {
  return generation;
}
