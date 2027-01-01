/**
 * Registering the `@opentelemetry/api` bridge (decision 0830): the package is imported only here, only when
 * `telemetry.otelApi` is on, and nothing is taken over from an SDK the app registered itself.
 */
import { setBaggageCarrier } from "./baggage";
import { createBridge, type OtelBridge } from "./otel-bridge";
import { createLoggerProvider } from "./otel-logs";
import { createMeterBridge, type MeterBridge } from "./otel-metrics";
import type { OtelApi, OtelLoggerProvider } from "./otel-types";

/** Where every 1.x copy of the API keeps its globals (`Symbol.for("opentelemetry.js.api.<major>")`). */
export const GLOBAL_KEY = Symbol.for("opentelemetry.js.api.1");

const NAMES = ["trace", "context", "propagation", "metrics", "logs"] as const;

interface Registered {
  readonly bridge: OtelBridge;
  readonly meters: MeterBridge;
  readonly loggers: OtelLoggerProvider;
}
const bridges = new WeakMap<OtelApi, Registered>();

/**
 * Which of the API's globals something registered already in this process, such as an SDK's tracer provider.
 *
 * @example
 * ```ts
 * registeredGlobals(); // ["trace", "context", "propagation"] after NodeSDK.start()
 * ```
 */
export function registeredGlobals(): string[] {
  const globals: unknown = Reflect.get(globalThis, GLOBAL_KEY);
  if (typeof globals !== "object" || globals === null) return [];
  return NAMES.filter((name) => Reflect.get(globals, name) !== undefined);
}

/** Loads the app's copy of the API; a function so tests can hand in a missing or a fake one. */
export type ApiLoader = () => Promise<unknown>;

// The specifier is cast so TypeScript does not resolve the optional package in an app that lacks it; Bun still
// sees a literal and bundles the app's copy, so the app, its libraries and the bridge share one module (0830).
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- the cast is what keeps TypeScript out.
const loadApi: ApiLoader = () => import("@opentelemetry/api" as string);

const isApi = (value: unknown): value is OtelApi =>
  typeof value === "object" &&
  value !== null &&
  ["trace", "context", "propagation", "metrics", "ROOT_CONTEXT", "INVALID_SPAN_CONTEXT", "createTraceState"].every(
    (key) => Reflect.get(value, key) !== undefined,
  );

/**
 * Imports `@opentelemetry/api` and registers the bridge as its global tracer provider, context manager,
 * propagator, meter provider and logger provider (decisions 0830 and 0855). Warns and registers nothing when the
 * package is missing or an SDK registered any of them first. Resolves to the function that unregisters it, or
 * `null`.
 *
 * @example
 * ```ts
 * const unregister = await registerOtelApi({ warn: (message) => log.warn(message) });
 * unregister?.();
 * ```
 */
export async function registerOtelApi(options: {
  readonly warn: (message: string) => void;
  readonly load?: ApiLoader;
}): Promise<(() => void) | null> {
  let api: unknown;
  try {
    api = await (options.load ?? loadApi)();
  } catch {
    options.warn(
      "whippet: telemetry.otelApi: @opentelemetry/api is not installed, so what is recorded with it is lost. " +
        "Install it with `bun add @opentelemetry/api`, or remove the option.",
    );
    return null;
  }
  if (!isApi(api)) {
    options.warn(
      "whippet: telemetry.otelApi: @opentelemetry/api did not load as version 1.x, so what is recorded with it is " +
        "lost. Install @opentelemetry/api 1.x.",
    );
    return null;
  }
  const taken = registeredGlobals();
  if (taken.length > 0) {
    options.warn(
      `whippet: telemetry.otelApi: an OpenTelemetry SDK already registered the global ${taken.join(", ")} in this ` +
        "process, so Whippet leaves it in place and spans, metrics and logs made with @opentelemetry/api go to that SDK, " +
        "not to Whippet. Remove the SDK's setup, or remove the option.",
    );
    return null;
  }
  // One bridge per copy of the API for the life of the process: a library keeps the tracer it took from the first
  // registration, so a restarted setup (a reloaded plugin) registers the same objects again.
  let made = bridges.get(api);
  if (made === undefined) {
    const bridge = createBridge(api);
    made = { bridge, meters: createMeterBridge(), loggers: createLoggerProvider(bridge) };
    bridges.set(api, made);
  }
  const { bridge, meters, loggers } = made;
  const { logs } = api;
  const registered = [
    api.context.setGlobalContextManager(bridge.contextManager),
    api.trace.setGlobalTracerProvider(bridge.provider),
    api.propagation.setGlobalPropagator(bridge.propagator),
    api.metrics.setGlobalMeterProvider(meters.provider),
    // The logs signal is in the package from 1.10 on; 1.9 has no `logs`, and records are then not bridged.
    logs?.setGlobalLoggerProvider(loggers) ?? true,
  ];
  meters.enable(options.warn);
  setBaggageCarrier(bridge);
  const unregister = (): void => {
    setBaggageCarrier(null);
    meters.disable();
    if (registered[0] === true) api.context.disable();
    if (registered[1] === true) api.trace.disable();
    if (registered[2] === true) api.propagation.disable();
    if (registered[3] === true) api.metrics.disable();
    if (registered[4] === true) logs?.disable();
  };
  if (registered.includes(false)) {
    // A copy of the API of another version made the globals first; the API refuses to mix them.
    unregister();
    options.warn(
      "whippet: telemetry.otelApi: @opentelemetry/api refused the registration (another copy of a different " +
        "version set up its globals first), so what is recorded with it is lost. Install one version of " +
        "@opentelemetry/api.",
    );
    return null;
  }
  return unregister;
}
