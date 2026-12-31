/**
 * The maintenance gate of the plugin (decision 0586): while the app is down, every request that reaches routing
 * gets a 503 with `Retry-After`. The health endpoint, static and prerendered files are answered before the gate,
 * so they keep working; a visitor holding the bypass cookie passes through.
 */
import { timingSafeEqual } from "node:crypto";
import { hashSecret, MAINTENANCE_COOKIE, readMaintenance, type MaintenanceState, type MaintenanceStore } from "./state";

/**
 * Options of {@link maintenanceGate}.
 *
 * @example
 * ```ts
 * const options: MaintenanceGateOptions = { store, production: true };
 * ```
 */
export interface MaintenanceGateOptions {
  readonly store: MaintenanceStore;
  /** Marks the bypass cookie `Secure`. */
  readonly production: boolean;
  /** Milliseconds a read state is reused before storage is asked again. Default 1000. */
  readonly refresh?: number;
  readonly now?: () => number;
}

/** Twelve hours: long enough for a deploy, short enough that a forgotten cookie expires. */
const COOKIE_AGE = 12 * 60 * 60;

const escapeHtml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/**
 * The built-in 503 page.
 *
 * @example
 * ```ts
 * maintenancePage("Back at 14:00."); // "<!doctype html>..."
 * ```
 */
export function maintenancePage(message: string | null): string {
  const line = message === null ? "We are making some changes and will be back shortly." : escapeHtml(message);
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Down for maintenance</title>' +
    "<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5}</style>" +
    `</head><body><main><h1>Down for maintenance</h1><p>${line}</p></main></body></html>`
  );
}

const sameHash = (a: string, b: string): boolean =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** A path segment decoded, or as written when it is not valid percent-encoding. */
function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function cookieValue(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

function wantsJson(request: Request, path: string): boolean {
  if (path === "/api" || path.startsWith("/api/")) return true;
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("application/json") && !accept.includes("text/html");
}

/**
 * The HTML of `app/pages/503.whip` for a request, or `null` for the built-in page.
 *
 * @example
 * ```ts
 * const page: MaintenancePage = () => Promise.resolve("<h1>Back soon</h1>");
 * ```
 */
export type MaintenancePage = () => Promise<string | null>;

/**
 * Creates the gate: a function that returns the 503 (or the bypass redirect) for a request while the app is
 * down, and `null` to let it through. `page` is only called for a 503 in HTML.
 *
 * @example
 * ```ts
 * const gate = maintenanceGate({ store, production });
 * plugin.onRequest(async ({ request }) => (await gate(request, () => Promise.resolve(null))) ?? undefined);
 * ```
 */
export function maintenanceGate(
  options: MaintenanceGateOptions,
): (request: Request, page: MaintenancePage) => Promise<Response | null> {
  const refresh = options.refresh ?? 1000;
  const now = options.now ?? Date.now;
  let state: MaintenanceState | null = null;
  let readAt = -Infinity;
  let reading: Promise<MaintenanceState | null> | null = null;
  const current = async (): Promise<MaintenanceState | null> => {
    if (now() - readAt < refresh) return state;
    // One read at a time, shared by the requests that arrive meanwhile.
    reading ??= readMaintenance(options.store)
      .catch(() => state)
      .finally(() => {
        readAt = now();
        reading = null;
      });
    state = await reading;
    return state;
  };
  return async (request, page) => {
    const down = await current();
    if (down === null) return null;
    const path = new URL(request.url).pathname;
    if (down.secret !== null) {
      // `/<secret>` sets the bypass cookie and goes home; the cookie holds the hash, never the secret.
      const candidate = path.slice(1);
      if (candidate !== "" && !candidate.includes("/") && sameHash(hashSecret(decoded(candidate)), down.secret)) {
        const secure = options.production ? "; Secure" : "";
        return new Response(null, {
          status: 303,
          headers: {
            location: "/",
            "cache-control": "no-store",
            "set-cookie": `${MAINTENANCE_COOKIE}=${down.secret}; Path=/; Max-Age=${String(COOKIE_AGE)}; HttpOnly; SameSite=Lax${secure}`,
          },
        });
      }
      const cookie = cookieValue(request, MAINTENANCE_COOKIE);
      if (cookie !== null && sameHash(cookie, down.secret)) return null;
    }
    const headers: Record<string, string> = { "cache-control": "no-store" };
    if (down.retry !== null) headers["retry-after"] = String(down.retry);
    if (wantsJson(request, path)) {
      return Response.json({ status: 503, error: "The app is down for maintenance." }, { status: 503, headers });
    }
    const html = (await page().catch(() => null)) ?? maintenancePage(down.message);
    headers["content-type"] = "text/html; charset=utf-8";
    return new Response(request.method === "HEAD" ? null : html, { status: 503, headers });
  };
}
