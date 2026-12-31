/**
 * The app-process half of the DevTools panel (decision 0441): turns tracing on and answers the dev server's
 * requests for a trace and the route list. Only the app process of `whippet dev` imports it. The dev server asks
 * over the loopback interface with a token it gave the process in its environment, so another page or program on
 * the machine cannot read traces from the app's private port.
 */
import { devtoolsSection, sectionsData } from "./sections";
import { findTrace, tracedRoutes } from "./trace";
import { recentSpans } from "../telemetry/runtime";
import { waterfall } from "../telemetry/waterfall";

/** The environment variable that carries the dev server's token to the app process. */
export const DEVTOOLS_TOKEN_ENV = "WHIPPET_DEVTOOLS_TOKEN";

/** The header the dev server sends the token in. */
export const DEVTOOLS_TOKEN_HEADER = "x-whippet-devtools-token";

/** Where the app process answers; never reachable through the dev server, which owns `/__whippet/devtools/`. */
export const DEVTOOLS_DATA_PATH = "/__whippet/devtools/data";

const NO_STORE = { "cache-control": "no-store" };

/** A section's action: `POST` with `{ section, ...message }` (decision 0549). */
async function sectionAction(request: Request): Promise<Response> {
  let message: unknown;
  try {
    message = await request.json();
  } catch {
    return new Response("The body is not JSON.", { status: 400, headers: NO_STORE });
  }
  const name: unknown = typeof message === "object" && message !== null ? Reflect.get(message, "section") : undefined;
  const act = typeof name === "string" ? devtoolsSection(name)?.act : undefined;
  if (act === undefined || typeof message !== "object" || message === null) {
    return new Response("Unknown section.", { status: 404, headers: NO_STORE });
  }
  try {
    // Checked to be a non-null object above; the section checks its own fields.
    return Response.json(await act(message as Readonly<Record<string, unknown>>), { headers: NO_STORE });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 400, headers: NO_STORE },
    );
  }
}

/** A section's HTML view: `GET ?view=<section>&...` (decision 0549). */
async function sectionView(name: string, params: URLSearchParams): Promise<Response> {
  const html = await devtoolsSection(name)?.view?.(params);
  if (html === undefined || html === null) return new Response("Not found", { status: 404, headers: NO_STORE });
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", ...NO_STORE } });
}

/**
 * Answers `GET /__whippet/devtools/data?trace=<id>` with `{ trace, routes, sections }` when the token matches,
 * `GET ...?view=<section>` with a section's HTML view, `POST` with a section's action, `403` when the token does
 * not match, and `null` for every other request, which the app then answers as usual.
 *
 * @example
 * ```ts
 * app.onRequest(({ request }) => devtoolsData(request, token) ?? undefined);
 * ```
 */
export function devtoolsData(request: Request, token: string): Response | Promise<Response> | null {
  const url = new URL(request.url);
  if (url.pathname !== DEVTOOLS_DATA_PATH) return null;
  if (token === "" || request.headers.get(DEVTOOLS_TOKEN_HEADER) !== token) {
    return new Response("Forbidden", { status: 403 });
  }
  if (request.method === "POST") return sectionAction(request);
  const view = url.searchParams.get("view");
  if (view !== null) return sectionView(view, url.searchParams);
  const id = url.searchParams.get("trace") ?? "";
  return sectionsData().then((sections) => {
    const trace = id === "" ? null : findTrace(id);
    // The request's spans, recorded by the telemetry pipeline `whippet dev` runs (decision 0729).
    const rows = trace?.otelTraceId === undefined ? [] : waterfall(recentSpans(trace.otelTraceId));
    return Response.json({ trace, routes: tracedRoutes(), sections, waterfall: rows }, { headers: NO_STORE });
  });
}
