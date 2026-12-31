/**
 * Registering the `@opentelemetry/api` bridge (decision 0830): the package is imported only here, only when
 * `telemetry.otelApi` is on, and nothing is taken over from an SDK the app registered itself.
 */
import { createBridge, type OtelBridge } from "./otel-bridge";
import type { OtelApi } from "./otel-types";

/** Where every 1.x copy of the API keeps its globals (`Symbol.for("opentelemetry.js.api.<major>")`). */
export const GLOBAL_KEY = Symbol.for("opentelemetry.js.api.1");

const NAMES = ["trace", "context", "propagation"] as const;
const bridges = new WeakMap<OtelApi, OtelBridge>();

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
  ["trace", "context", "propagation", "ROOT_CONTEXT", "INVALID_SPAN_CONTEXT", "createTraceState"].every(
    (key) => Reflect.get(value, key) !== undefined,
  );

/**
 * Imports `@opentelemetry/api` and registers the bridge as its global tracer provider, context manager and
 * propagator. Warns and registers nothing when the package is missing or an SDK registered any of the three first.
 * Resolves to the function that unregisters it, or `null`.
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
      "whippet: telemetry.otelApi: @opentelemetry/api is not installed, so spans made with it are not recorded. " +
        "Install it with `bun add @opentelemetry/api`, or remove the option.",
    );
    return null;
  }
  if (!isApi(api)) {
    options.warn(
      "whippet: telemetry.otelApi: @opentelemetry/api did not load as version 1.x, so spans made with it are not " +
        "recorded. Install @opentelemetry/api 1.x.",
    );
    return null;
  }
  const taken = registeredGlobals();
  if (taken.length > 0) {
    options.warn(
      `whippet: telemetry.otelApi: an OpenTelemetry SDK already registered the global ${taken.join(", ")} in this ` +
        "process, so Whippet leaves it in place and spans made with @opentelemetry/api go to that SDK, not to " +
        "Whippet's traces. Remove the SDK's setup, or remove the option.",
    );
    return null;
  }
  // One bridge per copy of the API for the life of the process: a library keeps the tracer it took from the first
  // registration, so a restarted setup (a reloaded plugin) registers the same objects again.
  let bridge = bridges.get(api);
  if (bridge === undefined) {
    bridge = createBridge(api);
    bridges.set(api, bridge);
  }
  const registered = [
    api.context.setGlobalContextManager(bridge.contextManager),
    api.trace.setGlobalTracerProvider(bridge.provider),
    api.propagation.setGlobalPropagator(bridge.propagator),
  ];
  const unregister = (): void => {
    if (registered[0] === true) api.context.disable();
    if (registered[1] === true) api.trace.disable();
    if (registered[2] === true) api.propagation.disable();
  };
  if (registered.includes(false)) {
    // A copy of the API of another version made the globals first; the API refuses to mix them.
    unregister();
    options.warn(
      "whippet: telemetry.otelApi: @opentelemetry/api refused the registration (another copy of a different " +
        "version set up its globals first), so spans made with it are not recorded. Install one version of " +
        "@opentelemetry/api.",
    );
    return null;
  }
  return unregister;
}
