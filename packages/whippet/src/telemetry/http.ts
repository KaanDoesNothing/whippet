/**
 * Incoming requests (decision 0723): a server span per routed request, named by the route template
 * (`GET /users/:id`), parented by the request's `traceparent`, with the request id as its trace id when the trace
 * starts here; and the request metrics of OpenTelemetry's HTTP conventions.
 */
import { requestId } from "../log/index";
import { extractContext, traceIdOf } from "./context";
import { DURATION_BUCKETS, histogram, metricsOn, upDownCounter } from "./metrics";
import { knownMethod } from "./outgoing";
import { SpanKind, enterSpan, now, redactedQuery, startSpan, tracingOn, type Span } from "./tracer";

interface Open {
  readonly span: Span | undefined;
  readonly start: number;
  readonly method: string;
  status: number | null;
}

const open = new WeakMap<Request, Open>();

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
  const url = new URL(request.url);
  const id = requestId(request);
  const parent = extractContext(request.headers);
  const query = redactedQuery(url.search);
  const own = traceIdOf(id);
  const span = startSpan(method, {
    kind: SpanKind.server,
    parent,
    ...(parent === null && own !== null ? { traceId: own } : {}),
    attributes: {
      "http.request.method": method,
      "url.path": url.pathname,
      "url.scheme": url.protocol.slice(0, -1),
      ...(query === "" ? {} : { "url.query": query }),
      "server.address": url.hostname,
      "whippet.request_id": id,
      ...(request.headers.has("user-agent") ? { "user_agent.original": request.headers.get("user-agent") ?? "" } : {}),
    },
  });
  // Also when the span is undefined: clears a span an earlier request left on this flow.
  enterSpan(span);
  open.set(request, { span, start: now(), method, status: null });
  if (metricsOn()) active().add(1, { "http.request.method": method });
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
    if (status >= 500) {
      span.setAttribute("error.type", String(status));
      span.setStatus(2);
    }
    span.end(end);
  }
  if (metricsOn()) {
    active().add(-1, { "http.request.method": found.method });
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
