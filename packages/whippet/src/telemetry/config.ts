/**
 * The `telemetry` option (decision 0724) and the standard `OTEL_*` environment variables, which win over the config
 * so an operator can point a build at another collector without a rebuild.
 */
import { parseDuration, type DurationString } from "../session/duration";
import type { OtlpProtocol } from "./otlp-proto";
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
  /** The OTLP/HTTP encoding: `"http/json"` (default) or `"http/protobuf"` (decision 0760). */
  readonly protocol?: OtlpProtocol;
  /** `"gzip"` compresses every export; default `"none"`. */
  readonly compression?: "gzip" | "none";
  /** Sends `log` and `ctx.log` records as OTLP log records when the exporter is `"otlp"`. Default on (decision 0761). */
  readonly logs?: boolean;
  /**
   * Records spans made with `@opentelemetry/api` (libraries, instrumentations, the app's own) in Whippet's traces,
   * as children of the current request's span; its metrics and logs with Whippet's own; and propagates W3C baggage.
   * Needs `@opentelemetry/api` installed. Default off (decisions 0830, 0855, 0857 and 0858).
   */
  readonly otelApi?: boolean;
}

/**
 * The three signals, each with its own URL, headers, encoding and compression.
 *
 * @example
 * ```ts
 * const signal: Signal = "logs";
 * ```
 */
export type Signal = "traces" | "metrics" | "logs";

/**
 * How one signal is sent.
 *
 * @example
 * ```ts
 * config.signals.logs.url; // "http://localhost:4318/v1/logs"
 * ```
 */
export interface SignalConfig {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly protocol: OtlpProtocol;
  readonly compression: "gzip" | "none";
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
  /** URL, headers, encoding and compression per signal. */
  readonly signals: Readonly<Record<Signal, SignalConfig>>;
  /** Log records are exported (the exporter is `"otlp"` and logs are not turned off). */
  readonly logs: boolean;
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
  /** Spans of `@opentelemetry/api` join Whippet's traces (decision 0830). */
  readonly otelApi: boolean;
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

function protocolOption(option: unknown): OtlpProtocol {
  if (option === undefined) return "http/json";
  if (option === "http/json" || option === "http/protobuf") return option;
  return fail("protocol", `${JSON.stringify(option)} is not a protocol`, 'Use "http/json" or "http/protobuf"');
}

function compressionOption(option: unknown): "gzip" | "none" {
  if (option === undefined) return "none";
  if (option === "gzip" || option === "none") return option;
  return fail("compression", `${JSON.stringify(option)} is not a compression`, 'Use "gzip" or "none"');
}

const note = (warnings: string[], message: string): void => {
  if (!warnings.includes(message)) warnings.push(message);
};

/** The environment's protocol wins; gRPC and unknown values are warned about, since platforms set them globally. */
function protocolFromEnv(option: OtlpProtocol, value: string | undefined, warnings: string[]): OtlpProtocol {
  const text = value?.trim().toLowerCase() ?? "";
  if (text === "") return option;
  if (text === "http/json" || text === "http/protobuf") return text;
  note(
    warnings,
    text === "grpc"
      ? `whippet: telemetry: the OTLP protocol is "grpc", which Whippet does not support; sending OTLP/HTTP ` +
          `(${option}) instead. Point the endpoint at the collector's HTTP port (4318) and set ` +
          "OTEL_EXPORTER_OTLP_PROTOCOL to http/protobuf."
      : `whippet: telemetry: the OTLP protocol ${JSON.stringify(value)} is unknown; sending ${option}. Use ` +
          "http/protobuf or http/json.",
  );
  return option;
}

function compressionFromEnv(option: "gzip" | "none", value: string | undefined, warnings: string[]): "gzip" | "none" {
  const text = value?.trim().toLowerCase() ?? "";
  if (text === "") return option;
  if (text === "gzip" || text === "none") return text;
  note(
    warnings,
    `whippet: telemetry: the OTLP compression ${JSON.stringify(value)} is unknown; using ${option}. Use gzip or none.`,
  );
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
  const protocol = protocolOption(options.protocol);
  const compression = compressionOption(options.compression);
  const logsOption: unknown = options.logs ?? true;
  if (typeof logsOption !== "boolean")
    fail("logs", "must be true or false", "Use logs: false to keep log records local");
  const otelApi: unknown = options.otelApi ?? false;
  if (typeof otelApi !== "boolean") {
    fail("otelApi", "must be true or false", "Use otelApi: true to record spans made with @opentelemetry/api");
  }
  const base = env.OTEL_EXPORTER_OTLP_ENDPOINT ?? options.endpoint ?? DEFAULT_ENDPOINT;
  checkUrl(base, "endpoint");
  const headers = { ...options.headers, ...parseHeaderList(env.OTEL_EXPORTER_OTLP_HEADERS) };
  const signal = (name: Signal): SignalConfig => {
    const upper = name.toUpperCase();
    const url = env[`OTEL_EXPORTER_OTLP_${upper}_ENDPOINT`] ?? joinPath(base, `/v1/${name}`);
    checkUrl(url, "endpoint");
    return {
      url,
      headers: { ...headers, ...parseHeaderList(env[`OTEL_EXPORTER_OTLP_${upper}_HEADERS`]) },
      protocol: protocolFromEnv(
        protocol,
        env[`OTEL_EXPORTER_OTLP_${upper}_PROTOCOL`] ?? env.OTEL_EXPORTER_OTLP_PROTOCOL,
        warnings,
      ),
      compression: compressionFromEnv(
        compression,
        env[`OTEL_EXPORTER_OTLP_${upper}_COMPRESSION`] ?? env.OTEL_EXPORTER_OTLP_COMPRESSION,
        warnings,
      ),
    };
  };
  const signals = { traces: signal("traces"), metrics: signal("metrics"), logs: signal("logs") };
  const tracesUrl = signals.traces.url;
  const metricsUrl = signals.metrics.url;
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
    tracesHeaders: signals.traces.headers,
    metricsHeaders: signals.metrics.headers,
    signals,
    logs: logsOption && exporter === "otlp" && env.OTEL_LOGS_EXPORTER?.trim().toLowerCase() !== "none",
    sampleRate: sampleRateOf(options.sampleRate, env),
    metrics,
    metricsExport: metrics && exporter === "otlp",
    endpoint: metrics && metricsObject.endpoint === true,
    token: token ?? null,
    interval,
    timeout: Number.isFinite(timeoutEnv) && timeoutEnv > 0 ? timeoutEnv : 10_000,
    resource: { ...resourceFromEnv(env), "service.name": serviceName },
    otelApi,
    warnings,
  };
}
