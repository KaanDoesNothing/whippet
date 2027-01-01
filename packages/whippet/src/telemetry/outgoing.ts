/**
 * Outgoing HTTP requests (decision 0723): a client span per request, `traceparent` added to its headers, and the
 * global `fetch` wrapped while telemetry is on, so app code, `fetch` lines and libraries are covered alike. The
 * span records the method, the URL without credentials and with secret query values hidden, and the status; never
 * headers or bodies.
 */
import { baggageIsolated, baggageOut } from "./baggage";
import { injectContext } from "./context";
import { REDACTED } from "../log/redact";
import { SpanKind, isolated, redactedQuery, startSpan, runInSpan, type Span } from "./tracer";

const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "CONNECT", "TRACE", "QUERY"]);

/**
 * The method as OpenTelemetry's HTTP conventions record it: a known method in upper case, else `_OTHER`.
 *
 * @example
 * ```ts
 * knownMethod("get"); // "GET"
 * knownMethod("PURGE"); // "_OTHER"
 * ```
 */
export function knownMethod(method: string): string {
  const upper = method.toUpperCase();
  return METHODS.has(upper) ? upper : "_OTHER";
}

/**
 * A URL safe for a span: user and password removed, secret query values replaced.
 *
 * @example
 * ```ts
 * safeUrl(new URL("https://u:p@api.example.com/x?token=1")); // "https://[redacted]:[redacted]@api.example.com/x?token=[redacted]"
 * ```
 */
export function safeUrl(url: URL): string {
  const auth = url.username === "" && url.password === "" ? "" : `${REDACTED}:${REDACTED}@`;
  const query = redactedQuery(url.search);
  return `${url.protocol}//${auth}${url.host}${url.pathname}${query === "" ? "" : `?${query}`}`;
}

function endWith(span: Span, response: Response): Response {
  span.setAttribute("http.response.status_code", response.status);
  if (response.status >= 400) {
    span.setAttribute("error.type", String(response.status));
    span.setStatus(2);
  }
  span.end();
  return response;
}

/**
 * Sends one request in a client span: adds `traceparent` (and `tracestate`) to `headers` unless already set, and
 * runs `send` isolated, so an in-process dispatch cannot change the caller's current span. Without tracing it only
 * calls `send`.
 *
 * @example
 * ```ts
 * const response = await traceOutgoing("GET", url, headers, () => dispatch(new Request(url, { headers })));
 * ```
 */
export async function traceOutgoing(
  method: string,
  url: URL,
  headers: Headers,
  send: () => Promise<Response>,
): Promise<Response> {
  const span = startSpan(knownMethod(method), {
    kind: SpanKind.client,
    attributes: {
      "http.request.method": knownMethod(method),
      "url.full": safeUrl(url),
      "server.address": url.hostname,
      ...(url.port === "" ? {} : { "server.port": Number(url.port) }),
    },
  });
  // Baggage goes on with or without a span: it is the caller's, not the trace's (decision 0857).
  baggageOut(headers);
  if (span === undefined) return send();
  injectContext(headers, span.context);
  try {
    return endWith(span, await isolated(() => baggageIsolated(() => runInSpan(span, send))));
  } catch (error) {
    span.setAttribute("error.type", error instanceof Error ? error.name : "Error");
    span.recordError(error);
    span.end();
    throw error;
  }
}

type Fetch = typeof fetch;

/**
 * Replaces `globalThis.fetch` with one that traces every request; returns the function that puts the original back.
 * A request whose URL cannot be read is sent untouched.
 *
 * @example
 * ```ts
 * const restore = instrumentFetch();
 * await fetch("https://api.example.com/rates"); // a client span, with traceparent sent
 * restore();
 * ```
 */
export function instrumentFetch(): () => void {
  const original: Fetch = globalThis.fetch;
  const traced = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    let url: URL;
    try {
      url = new URL(input instanceof Request ? input.url : input.toString());
    } catch {
      return original(input, init);
    }
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    return traceOutgoing(method, url, headers, () => original(input, { ...init, headers }));
  };
  // Bun's fetch also has `preconnect`; the wrapper keeps it.
  globalThis.fetch = Object.assign(traced, { preconnect: original.preconnect });
  return () => {
    globalThis.fetch = original;
  };
}
