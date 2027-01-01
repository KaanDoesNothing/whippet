/**
 * The Prometheus text exposition format, version 0.0.4 (decision 0726): `# HELP` and `# TYPE` once per family,
 * then one line per series; histograms as cumulative `_bucket{le="..."}` lines with `+Inf`, `_sum` and `_count`.
 * OpenTelemetry names become Prometheus names as the OpenTelemetry compatibility specification says: invalid
 * characters become `_`, the unit is appended (`_seconds`, `_bytes`), counters end in `_total`.
 */
import type { MetricPoint, MetricSnapshot } from "./metrics";
import type { AttributeValue } from "./tracer";

/** The `Content-Type` of the text format. */
export const PROMETHEUS_CONTENT_TYPE = "text/plain; version=0.0.4; charset=utf-8";

/**
 * Metrics of one process with labels that tell processes apart (`worker="0"`).
 *
 * @example
 * ```ts
 * const group: MetricGroup = { labels: { worker: "0" }, metrics: await collectMetrics() };
 * ```
 */
export interface MetricGroup {
  readonly labels: Readonly<Record<string, string>>;
  readonly metrics: readonly MetricSnapshot[];
}

// The unit table of the OpenTelemetry Prometheus compatibility specification; `PER_UNITS` for the part after `/`.
const UNITS: Readonly<Record<string, string>> = {
  d: "days",
  h: "hours",
  min: "minutes",
  s: "seconds",
  ms: "milliseconds",
  us: "microseconds",
  ns: "nanoseconds",
  By: "bytes",
  KiBy: "kibibytes",
  MiBy: "mebibytes",
  GiBy: "gibibytes",
  TiBy: "tibibytes",
  KBy: "kilobytes",
  MBy: "megabytes",
  GBy: "gigabytes",
  TBy: "terabytes",
  m: "meters",
  V: "volts",
  A: "amperes",
  J: "joules",
  W: "watts",
  g: "grams",
  Cel: "celsius",
  Hz: "hertz",
  "%": "percent",
};
const PER_UNITS: Readonly<Record<string, string>> = {
  s: "second",
  m: "minute",
  min: "minute",
  h: "hour",
  d: "day",
  w: "week",
  mo: "month",
  y: "year",
};

const sanitize = (text: string): string => text.replace(/[^a-zA-Z0-9_:]/g, "_").replace(/_+/g, "_");

/** The suffix of a UCUM unit: annotations in braces dropped, known units spelt out, `a/b` as `a_per_b`. */
function unitSuffix(unit: string, kind: MetricSnapshot["kind"]): string {
  const plain = unit.replace(/\{[^}]*\}/g, "").trim();
  if (plain === "1") return kind === "gauge" ? "ratio" : "";
  const slash = plain.indexOf("/");
  const [main, per] = slash < 0 ? [plain, ""] : [plain.slice(0, slash), plain.slice(slash + 1)];
  const parts = [UNITS[main] ?? main, per === "" ? "" : `per_${PER_UNITS[per] ?? UNITS[per] ?? per}`];
  return sanitize(parts.filter((part) => part !== "").join("_")).replace(/^_|_$/g, "");
}

/**
 * The Prometheus name of an OpenTelemetry metric.
 *
 * @example
 * ```ts
 * metricName("http.server.request.duration", "s", "histogram"); // "http_server_request_duration_seconds"
 * metricName("whippet.jobs.processed", "{job}", "counter"); // "whippet_jobs_processed_total"
 * metricName("net.throughput", "By/s", "gauge"); // "net_throughput_bytes_per_second"
 * ```
 */
export function metricName(name: string, unit: string, kind: MetricSnapshot["kind"]): string {
  let out = sanitize(name);
  if (/^[0-9]/.test(out)) out = `_${out}`;
  const suffix = unitSuffix(unit, kind);
  if (suffix !== "" && !out.endsWith(`_${suffix}`)) out = `${out}_${suffix}`;
  if (kind === "counter" && !out.endsWith("_total")) out = `${out}_total`;
  return out;
}

/**
 * A label name: characters other than letters, digits and `_` become `_`.
 *
 * @example
 * ```ts
 * labelName("http.response.status_code"); // "http_response_status_code"
 * ```
 */
export function labelName(name: string): string {
  const out = name.replace(/[^a-zA-Z0-9_]/g, "_");
  return /^[0-9]/.test(out) ? `_${out}` : out;
}

const escapeLabel = (value: string): string =>
  value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n");
const escapeHelp = (value: string): string => value.replaceAll("\\", "\\\\").replaceAll("\n", "\\n");

const labelValue = (value: AttributeValue): string => (Array.isArray(value) ? JSON.stringify(value) : String(value));

/**
 * A sample value as the format writes it: `+Inf`, `-Inf`, `NaN`, or the number.
 *
 * @example
 * ```ts
 * formatValue(Infinity); // "+Inf"
 * ```
 */
export function formatValue(value: number): string {
  if (Number.isNaN(value)) return "NaN";
  if (value === Infinity) return "+Inf";
  if (value === -Infinity) return "-Inf";
  return String(value);
}

function labels(pairs: readonly (readonly [string, string])[]): string {
  if (pairs.length === 0) return "";
  return `{${pairs.map(([name, value]) => `${name}="${escapeLabel(value)}"`).join(",")}}`;
}

const scopeLabels = (name: string, version: string | undefined): [string, string][] =>
  version === undefined
    ? [["otel_scope_name", name]]
    : [
        ["otel_scope_name", name],
        ["otel_scope_version", version],
      ];

function pointLines(name: string, metric: MetricSnapshot, point: MetricPoint, extra: MetricGroup["labels"]): string[] {
  const pairs: [string, string][] = [
    ...Object.entries(extra),
    ...Object.entries(point.attributes).map(([key, value]): [string, string] => [labelName(key), labelValue(value)]),
    // A library's metric keeps its scope, so two libraries' metrics of one name stay separate series (0856).
    ...(metric.scope === undefined ? [] : scopeLabels(metric.scope.name, metric.scope.version)),
  ];
  if (!("buckets" in point)) return [`${name}${labels(pairs)} ${formatValue(point.value)}`];
  const bounds = metric.bounds ?? [];
  const lines: string[] = [];
  let cumulative = 0;
  bounds.forEach((bound, index) => {
    cumulative += point.buckets[index] ?? 0;
    lines.push(`${name}_bucket${labels([...pairs, ["le", formatValue(bound)]])} ${String(cumulative)}`);
  });
  lines.push(`${name}_bucket${labels([...pairs, ["le", "+Inf"]])} ${String(point.count)}`);
  lines.push(`${name}_sum${labels(pairs)} ${formatValue(point.sum)}`);
  lines.push(`${name}_count${labels(pairs)} ${String(point.count)}`);
  return lines;
}

const TYPES: Readonly<Record<MetricSnapshot["kind"], string>> = {
  counter: "counter",
  updown: "gauge",
  gauge: "gauge",
  histogram: "histogram",
};

/**
 * Writes the metrics of one or more processes in the text format. A family appears once, with the series of every
 * group under it.
 *
 * @example
 * ```ts
 * new Response(prometheusText([{ labels: {}, metrics: await collectMetrics() }]), {
 *   headers: { "content-type": PROMETHEUS_CONTENT_TYPE },
 * });
 * ```
 */
export function prometheusText(groups: readonly MetricGroup[]): string {
  const families = new Map<string, { readonly metric: MetricSnapshot; readonly lines: string[] }>();
  for (const group of groups) {
    for (const metric of group.metrics) {
      const name = metricName(metric.name, metric.unit, metric.kind);
      let family = families.get(name);
      if (family === undefined) {
        family = { metric, lines: [] };
        families.set(name, family);
      }
      for (const point of metric.points) family.lines.push(...pointLines(name, metric, point, group.labels));
    }
  }
  const out: string[] = [];
  for (const [name, family] of families) {
    if (family.metric.description !== "") out.push(`# HELP ${name} ${escapeHelp(family.metric.description)}`);
    out.push(`# TYPE ${name} ${TYPES[family.metric.kind]}`);
    out.push(...family.lines);
  }
  return out.length === 0 ? "" : `${out.join("\n")}\n`;
}
