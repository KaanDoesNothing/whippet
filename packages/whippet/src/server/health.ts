/**
 * The health endpoint of decision 0303: with `health: true`, `GET <path>/health` (by default
 * `/_whippet/health`) answers `200` with a small JSON body, so a load balancer, an orchestrator or a Docker
 * `HEALTHCHECK` can tell that the process is up and which build it runs. It is answered before sessions,
 * middleware and routing, so it stays cheap and works whatever the app does with cookies.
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
 * Creates the handler for `GET` and `HEAD` requests to `<path>/health`; it returns `null` for every other request.
 * `buildId` is read per request, because a built server sets `WHIPPET_BUILD_ID` after the plugin's module loads.
 *
 * @example
 * ```ts
 * const health = healthCheck("/_whippet", () => live.buildId);
 * app.onRequest(({ request }) => health(request) ?? undefined);
 * ```
 */
export function healthCheck(path: string, buildId: () => string): (request: Request) => Response | null {
  const target = `${path}/health`;
  return (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    // Only the path is compared, so a cache-busting query string still reaches the check.
    if (new URL(request.url).pathname !== target) return null;
    const body: HealthBody = { status: "ok", buildId: buildId(), uptime: Math.round(process.uptime() * 10) / 10 };
    return new Response(request.method === "HEAD" ? null : JSON.stringify(body), {
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  };
}
