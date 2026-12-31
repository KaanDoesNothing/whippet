/**
 * The health endpoint of decision 0303: with `health: true`, `GET <path>/health` (by default
 * `/_whippet/health`) answers `200` with a small JSON body, so a load balancer, an orchestrator or a Docker
 * `HEALTHCHECK` can tell that the process is up and which build it runs. It is answered before sessions,
 * middleware and routing, so it stays cheap and works whatever the app does with cookies.
 *
 * Decision 0709 splits it in two: `<path>/health/live` says the process runs (restart it when this fails), and
 * `<path>/health/ready` says it should get traffic: `503` while it starts, drains or is at capacity.
 */

/**
 * The body of a health answer.
 *
 * @example
 * ```ts
 * const body: HealthBody = { status: "ok", buildId: "3f9a…", uptime: 12.5 };
 * ```
 */
export interface HealthBody {
  readonly status: "ok";
  /** The build id that live snapshots carry (decision 0181): equal on every process of one build. */
  readonly buildId: string;
  /** Seconds since the process started. */
  readonly uptime: number;
}

/**
 * Whether the process should get traffic (decision 0709).
 *
 * @example
 * ```ts
 * const state: Readiness = "draining";
 * ```
 */
export type Readiness = "ready" | "starting" | "draining" | "overloaded";

/**
 * The body of a readiness answer.
 *
 * @example
 * ```ts
 * const body: ReadyBody = { status: "ready", buildId: "3f9a…", uptime: 12.5 };
 * ```
 */
export interface ReadyBody {
  readonly status: Readiness;
  readonly buildId: string;
  readonly uptime: number;
}

/**
 * Creates the handler for `GET` and `HEAD` requests to `<path>/health`, `<path>/health/live` and
 * `<path>/health/ready`; it returns `null` for every other request. `buildId` is read per request, because a
 * built server sets `WHIPPET_BUILD_ID` after the plugin's module loads. `readiness` defaults to always ready.
 *
 * @example
 * ```ts
 * const health = healthCheck("/_whippet", () => live.buildId, () => (draining ? "draining" : "ready"));
 * app.onRequest(({ request }) => health(request) ?? undefined);
 * ```
 */
export function healthCheck(
  path: string,
  buildId: () => string,
  readiness: () => Readiness = () => "ready",
): (request: Request) => Response | null {
  const target = `${path}/health`;
  return (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    // Only the path is compared, so a cache-busting query string still reaches the check.
    const pathname = new URL(request.url).pathname;
    if (pathname !== target && pathname !== `${target}/live` && pathname !== `${target}/ready`) return null;
    const uptime = Math.round(process.uptime() * 10) / 10;
    const ready = pathname === `${target}/ready` ? readiness() : null;
    const body: HealthBody | ReadyBody =
      ready === null ? { status: "ok", buildId: buildId(), uptime } : { status: ready, buildId: buildId(), uptime };
    return new Response(request.method === "HEAD" ? null : JSON.stringify(body), {
      status: ready === null || ready === "ready" ? 200 : 503,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  };
}
