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

const UNITS: Readonly<Record<string, string>> = {
  s: "seconds",
  ms: "milliseconds",
  By: "bytes",
  "%": "percent",
};

/**
 * The Prometheus name of an OpenTelemetry metric.
 *
 * @example
 * ```ts
 * metricName("http.server.request.duration", "s", "histogram"); // "http_server_request_duration_seconds"
 * metricName("whippet.jobs.processed", "{job}", "counter"); // "whippet_jobs_processed_total"
 * ```
 */
export function metricName(name: string, unit: string, kind: MetricSnapshot["kind"]): string {
  let out = name.replace(/[^a-zA-Z0-9_:]/g, "_").replace(/_+/g, "_");
  if (/^[0-9]/.test(out)) out = `_${out}`;
  const suffix = UNITS[unit];
  if (suffix !== undefined && !out.endsWith(`_${suffix}`)) out = `${out}_${suffix}`;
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

function pointLines(name: string, metric: MetricSnapshot, point: MetricPoint, extra: MetricGroup["labels"]): string[] {
  const pairs: [string, string][] = [
    ...Object.entries(extra),
    ...Object.entries(point.attributes).map(([key, value]): [string, string] => [labelName(key), labelValue(value)]),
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
