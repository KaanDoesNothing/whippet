/**
 * `GET <path>/metrics` (decision 0726): the Prometheus text format, off by default, answered only with the
 * configured bearer token or, without one, only to a loopback address that no proxy forwarded. With several workers the answering worker
 * asks the supervisor for every worker's metrics, so one scrape sees the whole group (decision 0727).
 */
import { timingSafeEqual } from "node:crypto";
import { collectMetrics, type MetricSnapshot } from "./metrics";
import { PROMETHEUS_CONTENT_TYPE, prometheusText, type MetricGroup } from "./prometheus";

/**
 * Metrics of one worker, as the supervisor relays them.
 *
 * @example
 * ```ts
 * const worker: WorkerMetrics = { worker: "0", metrics: await collectMetrics() };
 * ```
 */
export interface WorkerMetrics {
  readonly worker: string;
  readonly metrics: readonly MetricSnapshot[];
}

let relay: (() => Promise<readonly WorkerMetrics[]>) | null = null;

/**
 * Sets how this worker gets the metrics of its group (`null`: only its own). `serveAsWorker` sets it.
 *
 * @example
 * ```ts
 * setMetricsRelay(() => askSupervisor());
 * ```
 */
export function setMetricsRelay(next: (() => Promise<readonly WorkerMetrics[]>) | null): void {
  relay = next;
}

/**
 * The text of the endpoint: this process's metrics, or every worker's with a `worker` label.
 *
 * @example
 * ```ts
 * const text = await metricsText();
 * ```
 */
export async function metricsText(): Promise<string> {
  if (relay !== null) {
    try {
      const workers = await relay();
      if (workers.length > 0) {
        const groups: MetricGroup[] = workers.map((entry) => ({
          labels: { worker: entry.worker },
          metrics: entry.metrics,
        }));
        return prometheusText(groups);
      }
    } catch {
      // The supervisor did not answer: this worker's own metrics are better than none.
    }
  }
  const worker = Bun.env.WHIPPET_WORKER_ID;
  return prometheusText([{ labels: worker === undefined ? {} : { worker }, metrics: await collectMetrics() }]);
}

// A reverse proxy on the same machine connects from a loopback address too; the headers it adds give it away.
const FORWARDED = ["forwarded", "x-forwarded-for", "x-real-ip"];
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/;

function sameToken(given: string, token: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The endpoint's handler: `null` for other paths. `address` is the peer's IP address.
 *
 * @example
 * ```ts
 * const metrics = metricsEndpoint("/_whippet/metrics", Bun.env.METRICS_TOKEN ?? null);
 * plugin.onRequest(({ request, server }) => metrics(request, server?.requestIP(request)?.address ?? null) ?? undefined);
 * ```
 */
export function metricsEndpoint(
  path: string,
  token: string | null,
): (request: Request, address: string | null) => Promise<Response> | null {
  const headers = { "content-type": PROMETHEUS_CONTENT_TYPE, "cache-control": "no-store" };
  return (request, address) => {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    if (new URL(request.url).pathname !== path) return null;
    if (token !== null) {
      const given = request.headers.get("authorization") ?? "";
      const match = /^Bearer\s+(.+)$/i.exec(given);
      if (match?.[1] === undefined || !sameToken(match[1].trim(), token)) {
        return Promise.resolve(
          new Response("Unauthorized", {
            status: 401,
            headers: { "www-authenticate": "Bearer", "cache-control": "no-store" },
          }),
        );
      }
    } else if (address === null || !LOOPBACK.test(address) || FORWARDED.some((name) => request.headers.has(name))) {
      return Promise.resolve(new Response("Forbidden", { status: 403, headers: { "cache-control": "no-store" } }));
    }
    return metricsText().then((text) => new Response(request.method === "HEAD" ? null : text, { headers }));
  };
}
