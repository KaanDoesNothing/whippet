/**
 * Incoming requests (decision 0723): a server span per routed request, named by the route template
 * (`GET /users/:id`), parented by the request's `traceparent`, with the request id as its trace id when the trace
 * starts here; and the request metrics of OpenTelemetry's HTTP conventions. Requests answered before routing
 * (files, scripts, health checks, refusals) get a short span named by what answered them, `GET static`, and the
 * same duration metric (decision 0762).
 */
import { requestId } from "../log/index";
import { baggageIn } from "./baggage";
import { extractContext, traceIdOf } from "./context";
import { DURATION_BUCKETS, histogram, metricsGeneration, metricsOn, upDownCounter } from "./metrics";
import { knownMethod } from "./outgoing";
import {
  CANCELLED,
  SpanKind,
  enterSpan,
  now,
  redactedQuery,
  startSpan,
  tracingOn,
  type Attributes,
  type Span,
} from "./tracer";

interface Open {
  readonly span: Span | undefined;
  readonly start: number;
  readonly method: string;
  /** Counted in `http.server.active_requests`, so it must be taken off once. */
  readonly counted: boolean;
  /** The metrics generation it was counted in (see `metricsGeneration`). */
  readonly generation: number;
  status: number | null;
}

const open = new WeakMap<Request, Open>();
const arrived = new WeakMap<Request, number>();

/**
 * Takes a request off `http.server.active_requests` when it is collected without Elysia having reported its end
 * (decision 0763): a response given by a later `onRequest` hook of the app, or a client that went away. The held
 * value is the method the request was counted under; the `Open` record is the token that unregisters it.
 */
const unfinished = new FinalizationRegistry<{ readonly method: string; readonly generation: number }>((held) => {
  if (held.generation === metricsGeneration()) active().add(-1, { "http.request.method": held.method });
});

const duration = () =>
  histogram("http.server.request.duration", {
    description: "Duration of HTTP server requests.",
    unit: "s",
    bounds: DURATION_BUCKETS,
  });
const active = () =>
  upDownCounter("http.server.active_requests", {
    description: "Number of active HTTP server requests.",
    unit: "{request}",
  });

/**
 * Starts the span and the timing of a request, and makes the span current for the hooks and handler that follow.
 *
 * @example
 * ```ts
 * plugin.onRequest(({ request }) => requestStarted(request));
 * ```
 */
export function requestStarted(request: Request): void {
  if (!tracingOn() && !metricsOn()) return;
  const method = knownMethod(request.method);
  const start = arrived.get(request) ?? now();
  const span = serverSpan(request, method, method, start);
  // Also when the span is undefined: clears a span an earlier request left on this flow.
  enterSpan(span);
  baggageIn(request.headers);
  const counted = metricsOn();
  const generation = metricsGeneration();
  const record: Open = { span, start, method, counted, generation, status: null };
  open.set(request, record);
  if (counted) {
    active().add(1, { "http.request.method": method });
    unfinished.register(request, { method, generation }, record);
  }
}

/** A server span for `request`, continuing its `traceparent`, else a trace whose id is the request id. */
function serverSpan(request: Request, name: string, method: string, start: number, extra: Attributes = {}) {
  if (!tracingOn()) return undefined;
  const url = new URL(request.url);
  const id = requestId(request);
  const parent = extractContext(request.headers);
  const query = redactedQuery(url.search);
  const own = traceIdOf(id);
  return startSpan(name, {
    kind: SpanKind.server,
    parent,
    startTime: start,
    ...(parent === null && own !== null ? { traceId: own } : {}),
    attributes: {
      "http.request.method": method,
      "url.path": url.pathname,
      "url.scheme": url.protocol.slice(0, -1),
      ...(query === "" ? {} : { "url.query": query }),
      "server.address": url.hostname,
      "whippet.request_id": id,
      ...(request.headers.has("user-agent") ? { "user_agent.original": request.headers.get("user-agent") ?? "" } : {}),
      ...extra,
    },
  });
}

/**
 * Notes when a request arrived; registered as the plugin's first `onRequest` hook, so the spans and durations of
 * every request, answered before routing or not, start there.
 *
 * @example
 * ```ts
 * plugin.onRequest(({ request }) => requestArrived(request));
 * ```
 */
export function requestArrived(request: Request): void {
  if (tracingOn() || metricsOn()) arrived.set(request, now());
}

/**
 * What answered a request before routing (decision 0762): route rules (redirects, CORS preflights), health
 * checks, cross-site and form-size refusals, public files (`prerendered` when the file is HTML), assets and
 * stylesheets, scripts and navigation chunks, maintenance mode, the overload gate.
 *
 * @example
 * ```ts
 * const by: EarlyAnswer = "static";
 * ```
 */
export type EarlyAnswer =
  "rule" | "health" | "refused" | "static" | "prerendered" | "asset" | "script" | "maintenance" | "overload";

/**
 * Passes on the answer of an `onRequest` hook, recording it when there is one: a server span `GET static` (not for
 * health checks, whose probes would bury real traces) and `http.server.request.duration` with
 * `whippet.answered_by`. Elysia never reports the end of these responses, so they are recorded here, when the
 * response is ready; a file's body still streams afterwards.
 *
 * @example
 * ```ts
 * plugin.onRequest(async ({ request }) => answeredEarly(request, await serveStatic(request), "static"));
 * ```
 */
export function answeredEarly(
  request: Request,
  response: Response | null | undefined,
  by: EarlyAnswer,
): Response | undefined {
  if (response === null || response === undefined) return undefined;
  if (!tracingOn() && !metricsOn()) return response;
  const kind =
    by === "static" && response.headers.get("content-type")?.startsWith("text/html") === true ? "prerendered" : by;
  const method = knownMethod(request.method);
  const status = response.status;
  const start = arrived.get(request) ?? now();
  const end = now();
  // Typed so the spreads stay plain attributes when compiled without exactOptionalPropertyTypes.
  const failed: Attributes = status >= 500 ? { "error.type": String(status) } : {};
  if (kind !== "health") {
    const span = serverSpan(request, `${method} ${kind}`, method, start, {
      "http.response.status_code": status,
      "whippet.answered_by": kind,
      ...failed,
    });
    if (status >= 500) span?.setStatus(2);
    span?.end(end);
  }
  if (metricsOn()) {
    duration().record((end - start) / 1000, {
      "http.request.method": method,
      "http.response.status_code": status,
      "whippet.answered_by": kind,
      ...failed,
    });
  }
  return response;
}

/**
 * Notes the status of the answer an error hook gave, which the end-of-response hook cannot see.
 *
 * @example
 * ```ts
 * noteStatus(request, response.status);
 * ```
 */
export function noteStatus(request: Request, status: number): void {
  const found = open.get(request);
  if (found !== undefined) found.status = status;
}

/**
 * The trace and span id of a request, for its log records: `{ traceId, spanId }`, or `{}` when it is not traced.
 *
 * @example
 * ```ts
 * ctx.log = log.child({ requestId: requestId(request), ...traceFields(request) });
 * ```
 */
export function traceFields(request: Request): { traceId?: string; spanId?: string } {
  const span = open.get(request)?.span;
  return span === undefined ? {} : { traceId: span.context.traceId, spanId: span.context.spanId };
}

/**
 * Ends the span of a request and records its duration, from what Elysia reports after the response.
 *
 * @example
 * ```ts
 * plugin.onAfterResponse({ as: "global" }, (context) => requestFinished(context));
 * ```
 */
export function requestFinished(context: {
  readonly request: Request;
  readonly route?: string | undefined;
  readonly set: { readonly status?: number | string | undefined };
  readonly responseValue?: unknown;
  readonly code?: unknown;
}): void {
  const found = open.get(context.request);
  if (found === undefined) return;
  open.delete(context.request);
  if (found.counted) {
    unfinished.unregister(found);
    if (found.generation === metricsGeneration()) active().add(-1, { "http.request.method": found.method });
  }
  const status =
    found.status ??
    (context.responseValue instanceof Response
      ? context.responseValue.status
      : context.code === "NOT_FOUND"
        ? 404
        : typeof context.set.status === "number"
          ? context.set.status
          : 200);
  // Elysia reports the matched pattern; a request that matched no route has none (its span is named by the method).
  const route = typeof context.route === "string" && context.route !== "" ? context.route : null;
  const end = now();
  const span = found.span;
  if (span !== undefined) {
    span.updateName(spanName(found.method, route));
    span.setAttribute("http.response.status_code", status);
    if (route !== null) span.setAttribute("http.route", route);
    // The client left before the answer was ready (decision 0825); read only for a recorded span.
    if (context.request.signal.aborted) span.setAttribute(CANCELLED, true);
    if (status >= 500) {
      span.setAttribute("error.type", String(status));
      span.setStatus(2);
    }
    span.end(end);
  }
  if (metricsOn()) {
    duration().record((end - found.start) / 1000, {
      "http.request.method": found.method,
      "http.response.status_code": status,
      ...(route === null ? {} : { "http.route": route }),
      ...(status >= 500 ? { "error.type": String(status) } : {}),
    });
  }
}

/**
 * The name a request's span ends with: `GET /users/:id`, or the method alone when no route matched.
 *
 * @example
 * ```ts
 * spanName("GET", "/users/:id"); // "GET /users/:id"
 * ```
 */
export function spanName(method: string, route: string | null): string {
  return route === null ? method : `${method} ${route}`;
}
