/**
 * The `telemetry` option (decision 0724) and the standard `OTEL_*` environment variables, which win over the config
 * so an operator can point a build at another collector without a rebuild.
 */
import { parseDuration, type DurationString } from "../session/duration";
import type { Attributes } from "./tracer";

/**
 * The `/_whippet/metrics` endpoint and the export of metrics.
 *
 * @example
 * ```ts
 * const metrics: MetricsOptions = { endpoint: true, token: Bun.env.METRICS_TOKEN };
 * ```
 */
export interface MetricsOptions {
  /** Answers `GET <path>/metrics` in the Prometheus text format. Off by default. */
  readonly endpoint?: boolean;
  /**
   * A bearer token the endpoint requires (`Authorization: Bearer <token>`). Without one, only requests from the
   * machine itself (a loopback address) are answered.
   */
  readonly token?: string | undefined;
  /** How often metrics are sent over OTLP when the exporter is `"otlp"`. Default `"60s"`. */
  readonly interval?: number | DurationString;
}

/**
 * The `telemetry` option: OpenTelemetry traces and metrics (decisions 0720 to 0729).
 *
 * @example
 * ```ts
 * defineConfig({
 *   telemetry: { serviceName: "shop", endpoint: "http://otel-collector:4318", sampleRate: 0.2 },
 * });
 * ```
 */
export interface TelemetryOptions {
  /** `service.name` of every span and metric. Defaults to `OTEL_SERVICE_NAME`, else `"whippet-app"`. */
  readonly serviceName?: string;
  /** Where spans and metrics go: `"otlp"` (default), `"console"` (log records) or `false` (metrics endpoint only). */
  readonly exporter?: "otlp" | "console" | false;
  /** The collector's base URL; `/v1/traces` and `/v1/metrics` are appended. Default `http://localhost:4318`. */
  readonly endpoint?: string;
  /** Headers of every export request, such as an API key of a hosted backend. */
  readonly headers?: Readonly<Record<string, string>>;
  /** The share of new traces kept, from 0 to 1. Default 1. A sampled parent's decision is followed. */
  readonly sampleRate?: number;
  /** Metrics: `false` turns the framework's metrics off; an object configures the endpoint. Default on. */
  readonly metrics?: boolean | MetricsOptions;
}

/**
 * The checked option with the environment applied.
 *
 * @example
 * ```ts
 * const config = telemetryConfig({ serviceName: "shop" }, Bun.env);
 * config?.tracesUrl; // "http://localhost:4318/v1/traces"
 * ```
 */
export interface TelemetryConfig {
  readonly exporter: "otlp" | "console" | false;
  readonly tracesUrl: string;
  readonly metricsUrl: string;
  readonly tracesHeaders: Readonly<Record<string, string>>;
  readonly metricsHeaders: Readonly<Record<string, string>>;
  readonly sampleRate: number;
  readonly metrics: boolean;
  readonly metricsExport: boolean;
  readonly endpoint: boolean;
  readonly token: string | null;
  /** Milliseconds between metric exports. */
  readonly interval: number;
  /** Milliseconds one export may take. */
  readonly timeout: number;
  readonly resource: Attributes;
  /** Problems worth a warning at startup, such as a protocol other than JSON. */
  readonly warnings: readonly string[];
}

/** The environment the option reads. */
export type TelemetryEnv = Readonly<Record<string, string | undefined>>;

const DEFAULT_ENDPOINT = "http://localhost:4318";

function fail(key: string, problem: string, fix: string): never {
  throw new TypeError(`whippet: ${key === "" ? "telemetry" : `telemetry.${key}`}: ${problem}. ${fix}.`);
}

function checkUrl(value: string, key: string): string {
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") return value;
  } catch {
    // Reported below.
  }
  return fail(key, `${JSON.stringify(value)} is not an http(s) URL`, 'Use a URL such as "http://localhost:4318"');
}

/**
 * Reads an `OTEL_*_HEADERS` value: `key=value` pairs separated by commas, values percent-decoded.
 *
 * @example
 * ```ts
 * parseHeaderList("api-key=abc%20def,team=web"); // { "api-key": "abc def", team: "web" }
 * ```
 */
export function parseHeaderList(value: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of (value ?? "").split(",")) {
    const at = pair.indexOf("=");
    if (at <= 0) continue;
    const key = pair.slice(0, at).trim();
    try {
      out[key] = decodeURIComponent(pair.slice(at + 1).trim());
    } catch {
      out[key] = pair.slice(at + 1).trim();
    }
  }
  return out;
}

const joinPath = (base: string, path: string): string => `${base.replace(/\/+$/, "")}${path}`;

function sampleRateOf(option: number | undefined, env: TelemetryEnv): number {
  const sampler = env.OTEL_TRACES_SAMPLER?.trim().toLowerCase();
  const arg = env.OTEL_TRACES_SAMPLER_ARG === undefined ? Number.NaN : Number(env.OTEL_TRACES_SAMPLER_ARG);
  // Every sampler here follows a remote parent's decision (decision 0721); the ratio applies to new traces.
  if (sampler === "always_on" || sampler === "parentbased_always_on") return 1;
  if (sampler === "always_off" || sampler === "parentbased_always_off") return 0;
  if ((sampler === "traceidratio" || sampler === "parentbased_traceidratio") && arg >= 0 && arg <= 1) return arg;
  if (option === undefined) return 1;
  if (typeof option !== "number" || Number.isNaN(option) || option < 0 || option > 1) {
    return fail("sampleRate", "must be a number from 0 to 1", "Use 0.1 to keep one new trace in ten");
  }
  return option;
}

function exporterOf(option: TelemetryOptions["exporter"], env: TelemetryEnv): "otlp" | "console" | false {
  const fromEnv = env.OTEL_TRACES_EXPORTER?.trim().toLowerCase();
  if (fromEnv === "none") return false;
  if (fromEnv === "otlp" || fromEnv === "console") return fromEnv;
  if (option === undefined) return "otlp";
  // Checked as a plain value: a JavaScript config is not type-checked.
  const value: unknown = option;
  if (value !== "otlp" && value !== "console" && value !== false) {
    return fail("exporter", `${JSON.stringify(option)} is not an exporter`, 'Use "otlp", "console" or false');
  }
  return option;
}

/**
 * Resource attributes from `OTEL_RESOURCE_ATTRIBUTES` (`key=value,...`, percent-decoded).
 *
 * @example
 * ```ts
 * resourceFromEnv({ OTEL_RESOURCE_ATTRIBUTES: "deployment.environment.name=prod" });
 * ```
 */
export function resourceFromEnv(env: TelemetryEnv): Attributes {
  return parseHeaderList(env.OTEL_RESOURCE_ATTRIBUTES);
}

/**
 * Checks the `telemetry` option and applies the environment. `null` when telemetry is off: no option (or `false`),
 * or `OTEL_SDK_DISABLED=true`. A bad value throws in the startup error format.
 *
 * @example
 * ```ts
 * const config = telemetryConfig(options.telemetry, Bun.env);
 * ```
 */
export function telemetryConfig(
  option: TelemetryOptions | boolean | undefined,
  env: TelemetryEnv,
): TelemetryConfig | null {
  if (option === undefined || option === false) return null;
  if (env.OTEL_SDK_DISABLED?.trim().toLowerCase() === "true") return null;
  const raw: unknown = option;
  if (raw !== true && (typeof raw !== "object" || raw === null)) {
    return fail("", "must be true, false or an object", 'Use telemetry: { serviceName: "shop" }');
  }
  const options: TelemetryOptions = option === true ? {} : option;
  const warnings: string[] = [];
  const protocol = env.OTEL_EXPORTER_OTLP_TRACES_PROTOCOL ?? env.OTEL_EXPORTER_OTLP_PROTOCOL;
  if (protocol !== undefined && protocol.trim() !== "" && protocol.trim() !== "http/json") {
    warnings.push(
      `whippet: telemetry: OTEL_EXPORTER_OTLP_PROTOCOL is ${JSON.stringify(protocol)}, but Whippet sends OTLP/HTTP ` +
        "JSON only. Collectors accept it on the same port; set the variable to http/json to silence this.",
    );
  }
  const base = env.OTEL_EXPORTER_OTLP_ENDPOINT ?? options.endpoint ?? DEFAULT_ENDPOINT;
  checkUrl(base, "endpoint");
  const tracesUrl = env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT ?? joinPath(base, "/v1/traces");
  const metricsUrl = env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT ?? joinPath(base, "/v1/metrics");
  checkUrl(tracesUrl, "endpoint");
  checkUrl(metricsUrl, "endpoint");
  const headers = { ...options.headers, ...parseHeaderList(env.OTEL_EXPORTER_OTLP_HEADERS) };
  const metricsOption = options.metrics ?? true;
  const metrics = metricsOption !== false && env.OTEL_METRICS_EXPORTER?.trim().toLowerCase() !== "none";
  const metricsObject: MetricsOptions = typeof metricsOption === "object" ? metricsOption : {};
  const token = metricsObject.token;
  if (token !== undefined && (typeof token !== "string" || token.length < 16)) {
    fail("metrics.token", "must be a string of at least 16 characters", "Use a long random value from the environment");
  }
  const intervalEnv = Number(env.OTEL_METRIC_EXPORT_INTERVAL);
  const interval =
    Number.isFinite(intervalEnv) && intervalEnv > 0
      ? intervalEnv
      : parseDuration(metricsObject.interval ?? 60, "telemetry.metrics.interval") * 1000;
  const timeoutEnv = Number(env.OTEL_EXPORTER_OTLP_TIMEOUT);
  const exporter = exporterOf(options.exporter, env);
  const serviceName = env.OTEL_SERVICE_NAME ?? options.serviceName ?? "whippet-app";
  if (typeof serviceName !== "string" || serviceName === "") {
    fail("serviceName", "must be a non-empty string", 'Use the name of the app, such as "shop"');
  }
  return {
    exporter,
    tracesUrl,
    metricsUrl,
    tracesHeaders: { ...headers, ...parseHeaderList(env.OTEL_EXPORTER_OTLP_TRACES_HEADERS) },
    metricsHeaders: { ...headers, ...parseHeaderList(env.OTEL_EXPORTER_OTLP_METRICS_HEADERS) },
    sampleRate: sampleRateOf(options.sampleRate, env),
    metrics,
    metricsExport: metrics && exporter === "otlp",
    endpoint: metrics && metricsObject.endpoint === true,
    token: token ?? null,
    interval,
    timeout: Number.isFinite(timeoutEnv) && timeoutEnv > 0 ? timeoutEnv : 10_000,
    resource: { ...resourceFromEnv(env), "service.name": serviceName },
    warnings,
  };
}
