/**
 * The meter provider of the `@opentelemetry/api` bridge (decisions 0855 and 0856): instruments made through the API
 * are Whippet metrics under the library's instrumentation scope, so they reach the OTLP metrics export and the
 * Prometheus endpoint with Whippet's own. Observable instruments are read through their callbacks whenever metrics
 * are collected (an export or a scrape); a batch callback runs once per collection.
 */
import { attributesOf } from "./otel-bridge";
import { MAX_SERIES, scopedInstrument, type InstrumentKind, type MetricObservation } from "./metrics";
import type { Attributes, SpanScope } from "./tracer";
import type {
  OtelMetricAttributes,
  OtelBatchCallback,
  OtelCounter,
  OtelMeter,
  OtelMeterProvider,
  OtelMetricOptions,
  OtelObservable,
  OtelObservableCallback,
  OtelRecorder,
} from "./otel-types";

/**
 * The histogram buckets of the OpenTelemetry SDK, for a histogram made without advice (milliseconds, as the SDK's
 * default view assumes).
 */
export const SDK_BUCKETS: readonly number[] = [0, 5, 10, 25, 50, 75, 100, 250, 500, 750, 1000, 2500, 5000, 7500, 10000];

/**
 * The meter provider, and the switch that makes its instruments record: on while it is registered with the API.
 *
 * @example
 * ```ts
 * const meters = createMeterBridge();
 * meters.enable((message) => log.warn(message));
 * api.metrics.setGlobalMeterProvider(meters.provider);
 * ```
 */
export interface MeterBridge {
  readonly provider: OtelMeterProvider;
  enable(warn: (message: string) => void): void;
  disable(): void;
}

/**
 * Bucket boundaries a histogram's advice gives: finite numbers, sorted, without repeats (the SDK sorts them and
 * drops infinities too); the SDK's default buckets when there is no usable advice.
 *
 * @example
 * ```ts
 * bucketsOf({ advice: { explicitBucketBoundaries: [1, 0.1, Infinity] } }); // [0.1, 1]
 * ```
 */
export function bucketsOf(options: OtelMetricOptions | undefined): readonly number[] {
  const advised = options?.advice?.explicitBucketBoundaries;
  if (!Array.isArray(advised)) return SDK_BUCKETS;
  const finite = advised.filter((bound) => typeof bound === "number" && Number.isFinite(bound));
  return [...new Set(finite)].sort((a, b) => a - b);
}

/**
 * A measurement as the SDK takes it: finite numbers only, and an integer instrument (`valueType` 0) truncates.
 *
 * @example
 * ```ts
 * measured(2.7, { valueType: 0 }); // 2
 * ```
 */
export function measured(value: unknown, options: OtelMetricOptions | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return options?.valueType === 0 ? Math.trunc(value) : value;
}

const keyOf = (attributes: Attributes): string =>
  JSON.stringify(
    Object.keys(attributes)
      .sort()
      .map((key) => [key, attributes[key]]),
  );

type ApiKind =
  | "counter"
  | "upDownCounter"
  | "histogram"
  | "gauge"
  | "observableCounter"
  | "observableUpDownCounter"
  | "observableGauge";

const WHIPPET_KIND: Readonly<Record<ApiKind, InstrumentKind>> = {
  counter: "counter",
  upDownCounter: "updown",
  histogram: "histogram",
  gauge: "gauge",
  observableCounter: "counter",
  observableUpDownCounter: "updown",
  observableGauge: "gauge",
};

interface Observed {
  readonly callbacks: Set<OtelObservableCallback>;
  readonly options: OtelMetricOptions | undefined;
}

/** Observations of one collection, per observable, by attribute set (the last one of a set wins, as in the SDK). */
type Round = Map<OtelObservable, Map<string, MetricObservation>>;

const noopCounter: OtelCounter = { add: () => undefined };
const noopRecorder: OtelRecorder = { record: () => undefined };
const noopObservable: OtelObservable = { addCallback: () => undefined, removeCallback: () => undefined };

/**
 * Makes the meter provider. One is made per copy of the API for the life of the process, like the tracer provider
 * (0830): a library keeps the meter and instruments it took, so a restarted setup registers the same objects.
 *
 * @example
 * ```ts
 * const meters = createMeterBridge();
 * meters.provider.getMeter("shop-lib").createCounter("orders.placed").add(1);
 * ```
 */
export function createMeterBridge(): MeterBridge {
  let warn: ((message: string) => void) | null = null;
  const observables = new Map<OtelObservable, Observed>();
  const batches = new Map<OtelBatchCallback, Set<OtelObservable>>();
  const rounds = new WeakMap<object, Promise<Round>>();

  function observeInto(
    round: Round,
    observable: OtelObservable,
    value: unknown,
    attributes?: OtelMetricAttributes,
  ): void {
    const observed = observables.get(observable);
    const series = round.get(observable);
    if (observed === undefined || series === undefined) return;
    const checked = measured(value, observed.options);
    if (checked === null) return;
    const kept = attributesOf(attributes);
    const key = keyOf(kept);
    // The cardinality limit of Whippet's metrics (0725); a callback reporting more sets loses the rest.
    if (!series.has(key) && series.size >= MAX_SERIES) return;
    series.set(key, { value: checked, attributes: kept });
  }

  async function runRound(): Promise<Round> {
    const round: Round = new Map();
    for (const observable of observables.keys()) round.set(observable, new Map());
    if (warn === null) return round;
    const calls: Promise<void>[] = [];
    // A callback that throws or rejects loses its own observations only.
    const call = (run: () => void | Promise<void>): void => {
      calls.push(
        (async () => {
          try {
            await run();
          } catch {
            // Nothing: as with Whippet's gauges, a failed read reports nothing.
          }
        })(),
      );
    };
    for (const [observable, observed] of observables) {
      for (const callback of observed.callbacks) {
        call(() =>
          callback({
            observe: (value, attributes) => {
              observeInto(round, observable, value, attributes);
            },
          }),
        );
      }
    }
    for (const [callback, members] of batches) {
      call(() =>
        callback({
          observe(observable, value, attributes) {
            // As the SDK: only the observables the callback was registered with.
            if (members.has(observable)) observeInto(round, observable, value, attributes);
          },
        }),
      );
    }
    await Promise.all(calls);
    return round;
  }

  function roundOf(collection: object): Promise<Round> {
    let found = rounds.get(collection);
    if (found === undefined) {
      found = runRound();
      rounds.set(collection, found);
    }
    return found;
  }

  function meter(scope: SpanScope): OtelMeter {
    const made = new Map<string, { readonly kind: ApiKind; readonly instrument: object }>();

    /** The instrument of that name, the one made before when the kind matches, `null` on a conflict. */
    function find<T extends object>(name: string, kind: ApiKind, make: () => T): T | null {
      // Instrument names are case-insensitive in OpenTelemetry.
      const key = name.toLowerCase();
      const existing = made.get(key);
      if (existing !== undefined) {
        if (existing.kind === kind) return existing.instrument as T; // Made by `make` for this same kind.
        warn?.(
          `whippet: telemetry.otelApi: the meter ${scope.name} already has an instrument ${name} of another kind, ` +
            "so this one records nothing. Give the instrument another name.",
        );
        return null;
      }
      const instrument = make();
      made.set(key, { kind, instrument });
      return instrument;
    }

    function synchronous(name: string, kind: ApiKind, options: OtelMetricOptions | undefined) {
      const record = scopedInstrument(name, WHIPPET_KIND[kind], {
        scope,
        description: options?.description ?? "",
        unit: options?.unit ?? "",
        ...(kind === "histogram" ? { bounds: bucketsOf(options) } : {}),
      });
      return (value: number, attributes?: OtelMetricAttributes): void => {
        if (warn === null) return;
        const checked = measured(value, options);
        // Counters and histograms take no negative values, as the SDK drops them.
        if (checked === null || (checked < 0 && (kind === "counter" || kind === "histogram"))) return;
        record(checked, attributesOf(attributes));
      };
    }

    function observable(name: string, kind: ApiKind, options: OtelMetricOptions | undefined): OtelObservable {
      const self: OtelObservable = {
        addCallback(callback) {
          observables.get(self)?.callbacks.add(callback);
        },
        removeCallback(callback) {
          observables.get(self)?.callbacks.delete(callback);
        },
      };
      observables.set(self, { callbacks: new Set(), options });
      scopedInstrument(name, WHIPPET_KIND[kind], {
        scope,
        description: options?.description ?? "",
        unit: options?.unit ?? "",
        observe: async (collection) => [...((await roundOf(collection)).get(self)?.values() ?? [])],
      });
      return self;
    }

    return {
      createCounter: (name, options) =>
        find(name, "counter", () => ({ add: synchronous(name, "counter", options) })) ?? noopCounter,
      createUpDownCounter: (name, options) =>
        find(name, "upDownCounter", () => ({ add: synchronous(name, "upDownCounter", options) })) ?? noopCounter,
      createHistogram: (name, options) =>
        find(name, "histogram", () => ({ record: synchronous(name, "histogram", options) })) ?? noopRecorder,
      createGauge: (name, options) =>
        find(name, "gauge", () => ({ record: synchronous(name, "gauge", options) })) ?? noopRecorder,
      createObservableCounter: (name, options) =>
        find(name, "observableCounter", () => observable(name, "observableCounter", options)) ?? noopObservable,
      createObservableUpDownCounter: (name, options) =>
        find(name, "observableUpDownCounter", () => observable(name, "observableUpDownCounter", options)) ??
        noopObservable,
      createObservableGauge: (name, options) =>
        find(name, "observableGauge", () => observable(name, "observableGauge", options)) ?? noopObservable,
      addBatchObservableCallback(callback, members) {
        const known = batches.get(callback) ?? new Set<OtelObservable>();
        for (const member of members) known.add(member);
        batches.set(callback, known);
      },
      removeBatchObservableCallback(callback, members) {
        const known = batches.get(callback);
        if (known === undefined) return;
        for (const member of members) known.delete(member);
        if (known.size === 0) batches.delete(callback);
      },
    };
  }

  const meters = new Map<string, OtelMeter>();
  const provider: OtelMeterProvider = {
    getMeter(name, version) {
      // An empty name becomes `unknown`, as the SDK does; one meter per scope, so instruments are never made twice.
      const scoped = name === "" ? "unknown" : name;
      const key = `${scoped}\n${version ?? ""}`;
      let found = meters.get(key);
      if (found === undefined) {
        found = meter(version === undefined || version === "" ? { name: scoped } : { name: scoped, version });
        meters.set(key, found);
      }
      return found;
    },
  };

  return {
    provider,
    enable(next) {
      warn = next;
    },
    disable() {
      warn = null;
    },
  };
}
