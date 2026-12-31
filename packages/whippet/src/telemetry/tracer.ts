/**
 * Spans (decision 0720): the current span of an async flow, starting and ending spans, and where ended spans go.
 *
 * Off until {@link setPipeline} installs a pipeline; until then every hook in the framework is one `null` check and
 * calls the traced function directly, so an app without `telemetry` pays nothing measurable (decision 0729).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { REDACTED, secretKeys } from "../log/redact";
import { randomSpanId, randomTraceId, sampledByRatio, type SpanContext } from "./context";
import { isCancellation } from "../server/cancel";

/**
 * The attribute of a span whose work stopped because its client left (decision 0825): `true`, with the status left
 * unset, so cancelled work is told apart from failures.
 *
 * @example
 * ```ts
 * span.setAttribute(CANCELLED, true);
 * ```
 */
export const CANCELLED = "whippet.cancelled";

/**
 * A span attribute value, as OTLP carries them.
 *
 * @example
 * ```ts
 * const value: AttributeValue = 200;
 * ```
 */
export type AttributeValue = string | number | boolean | readonly string[] | readonly number[] | readonly boolean[];

/**
 * Attributes of a span, a metric point or the resource.
 *
 * @example
 * ```ts
 * const attributes: Attributes = { "http.request.method": "GET", "http.response.status_code": 200 };
 * ```
 */
export type Attributes = Record<string, AttributeValue>;

/**
 * The OTLP span kinds, with their wire numbers.
 *
 * @example
 * ```ts
 * startSpan("GET /users/:id", { kind: SpanKind.server });
 * ```
 */
export const SpanKind = { internal: 1, server: 2, client: 3, producer: 4, consumer: 5 } as const;

/**
 * One of {@link SpanKind}.
 *
 * @example
 * ```ts
 * const kind: SpanKindValue = SpanKind.client; // 3
 * ```
 */
export type SpanKindValue = (typeof SpanKind)[keyof typeof SpanKind];

/**
 * A span that has ended, as exporters and the DevTools receive it. Times are milliseconds since the epoch with
 * sub-millisecond precision.
 *
 * @example
 * ```ts
 * const ms = span.endTime - span.startTime;
 * ```
 */
export interface FinishedSpan {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId: string | null;
  readonly traceState: string | null;
  readonly name: string;
  readonly kind: SpanKindValue;
  readonly startTime: number;
  readonly endTime: number;
  readonly attributes: Attributes;
  readonly events: readonly { readonly name: string; readonly time: number; readonly attributes: Attributes }[];
  readonly links: readonly { readonly context: SpanContext; readonly attributes: Attributes }[];
  /** 0 unset, 1 ok, 2 error, as in OTLP. */
  readonly status: { readonly code: 0 | 1 | 2; readonly message?: string };
  /** The library that made the span, when it is not Whippet: a tracer of `@opentelemetry/api` (decision 0831). */
  readonly scope?: SpanScope;
}

/**
 * The instrumentation scope of a span: the name and version a library passed to `trace.getTracer()`.
 *
 * @example
 * ```ts
 * const scope: SpanScope = { name: "@prisma/instrumentation", version: "6.0.0" };
 * ```
 */
export interface SpanScope {
  readonly name: string;
  readonly version?: string;
}

/**
 * A span in progress. Not sampled spans still carry ids, so the trace context reaches the next service, but record
 * nothing.
 *
 * @example
 * ```ts
 * span.setAttribute("whippet.cache.result", "hit");
 * ```
 */
export interface Span {
  readonly context: SpanContext;
  readonly recording: boolean;
  setAttribute(key: string, value: AttributeValue): void;
  /** Adds an event, at `time` (milliseconds since the epoch) or now. */
  addEvent(name: string, attributes?: Attributes, time?: number): void;
  /** Links another span after the start, as `addLink` of `@opentelemetry/api` does. */
  addLink(context: SpanContext, attributes?: Attributes): void;
  /**
   * Marks the span failed and adds an `exception` event (type, message without credentials, stack). An abort (an
   * `AbortError`) sets `whippet.cancelled` instead (decision 0825).
   */
  recordError(error: unknown): void;
  setStatus(code: 0 | 1 | 2, message?: string): void;
  /** Renames the span, such as a request span once its route is known. */
  updateName(name: string): void;
  end(endTime?: number): void;
}

/**
 * Options of {@link startSpan}.
 *
 * @example
 * ```ts
 * const options: StartSpanOptions = { kind: SpanKind.client, attributes: { "http.request.method": "GET" } };
 * ```
 */
export interface StartSpanOptions {
  readonly kind?: SpanKindValue;
  readonly attributes?: Attributes;
  /** The parent: a span, a remote context, or `null` for a new trace. Defaults to the current span. */
  readonly parent?: Span | SpanContext | null;
  /** Spans this one is caused by but not a child of, such as the request that queued a job. */
  readonly links?: readonly SpanContext[];
  /** The trace id of a new trace; random when absent. */
  readonly traceId?: string;
  readonly startTime?: number;
  /** The library that makes the span; Whippet's own spans leave it out. */
  readonly scope?: SpanScope;
}

/**
 * Where ended spans go and how traces are sampled; installed by the plugin from the `telemetry` option.
 *
 * @example
 * ```ts
 * setPipeline({ sampleRate: 1, onEnd: (span) => exporter.add(span) });
 * ```
 */
export interface Pipeline {
  /** Share of new traces kept, from 0 to 1. A remote parent's decision is followed. */
  readonly sampleRate: number;
  readonly onEnd: (span: FinishedSpan) => void;
  /** Extra field names whose values are hidden, from `logging.redact`. */
  readonly redact?: readonly string[];
}

let pipeline: Pipeline | null = null;
let isSecret: (key: string) => boolean = secretKeys();
const current = new AsyncLocalStorage<Span | undefined>();

/**
 * Installs the pipeline (`null` turns tracing off again).
 *
 * @example
 * ```ts
 * setPipeline(null);
 * ```
 */
export function setPipeline(next: Pipeline | null): void {
  pipeline = next;
  isSecret = secretKeys(next?.redact ?? []);
}

/**
 * Whether tracing is on in this process.
 *
 * @example
 * ```ts
 * if (tracingOn()) span.setAttribute("db.query.summary", summary);
 * ```
 */
export function tracingOn(): boolean {
  return pipeline !== null;
}

/**
 * The time now in milliseconds since the epoch, with sub-millisecond precision.
 *
 * @example
 * ```ts
 * const at = now();
 * ```
 */
export function now(): number {
  return performance.timeOrigin + performance.now();
}

/**
 * The span of the current async flow, or `undefined`.
 *
 * @example
 * ```ts
 * activeSpan()?.setAttribute("app.user_kind", "admin");
 * ```
 */
export function activeSpan(): Span | undefined {
  return pipeline === null ? undefined : current.getStore();
}

const MAX_EVENTS = 32;
const MAX_STRING = 2048;
const CREDENTIALS = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g;

const cut = (text: string): string => (text.length > MAX_STRING ? `${text.slice(0, MAX_STRING)}…` : text);

/**
 * A string safe for a span: credentials removed and cut at 2048 characters.
 *
 * @example
 * ```ts
 * safeText("failed with Bearer abc"); // "failed with Bearer [redacted]"
 * ```
 */
export function safeText(text: string): string {
  return cut(text.replace(CREDENTIALS, `$1 ${REDACTED}`));
}

const NOOP_SPAN = (context: SpanContext): Span => ({
  context,
  recording: false,
  setAttribute: () => undefined,
  addEvent: () => undefined,
  addLink: () => undefined,
  recordError: () => undefined,
  setStatus: () => undefined,
  updateName: () => undefined,
  end: () => undefined,
});

function parentContext(parent: Span | SpanContext | null | undefined): SpanContext | null {
  if (parent === null) return null;
  if (parent === undefined) return current.getStore()?.context ?? null;
  return "context" in parent ? parent.context : parent;
}

/**
 * Starts a span, a child of the current span unless `parent` says otherwise. Returns `undefined` while tracing is
 * off. A new trace is sampled by the ratio; a child follows its parent's decision.
 *
 * @example
 * ```ts
 * const span = startSpan("GET /users/:id", { kind: SpanKind.server, parent: extractContext(request.headers) });
 * span?.end();
 * ```
 */
export function startSpan(name: string, options: StartSpanOptions = {}): Span | undefined {
  const active = pipeline;
  if (active === null) return undefined;
  const parent = parentContext(options.parent);
  const traceId = parent?.traceId ?? options.traceId ?? randomTraceId();
  const linked = options.links?.find((link) => link.sampled);
  const sampled = parent?.sampled ?? (linked !== undefined || sampledByRatio(traceId, active.sampleRate));
  const context: SpanContext = { traceId, spanId: randomSpanId(), sampled, traceState: parent?.traceState ?? null };
  if (!sampled) return NOOP_SPAN(context);
  const attributes: Attributes = {};
  for (const [key, value] of Object.entries(options.attributes ?? {})) {
    attributes[key] = typeof value === "string" ? cut(value) : value;
  }
  const events: { name: string; time: number; attributes: Attributes }[] = [];
  let status: FinishedSpan["status"] = { code: 0 };
  const startTime = options.startTime ?? now();
  let ended = false;
  let spanName = name;
  const links: { context: SpanContext; attributes: Attributes }[] = (options.links ?? []).map((link) => ({
    context: link,
    attributes: {},
  }));
  const addEvent = (eventName: string, eventAttributes: Attributes = {}, time = now()): void => {
    if (!ended && events.length < MAX_EVENTS) events.push({ name: eventName, time, attributes: eventAttributes });
  };
  return {
    context,
    recording: true,
    setAttribute(key, value) {
      if (!ended) attributes[key] = typeof value === "string" ? cut(value) : value;
    },
    addEvent,
    addLink(link, linkAttributes = {}) {
      if (!ended && links.length < MAX_EVENTS) links.push({ context: link, attributes: linkAttributes });
    },
    recordError(error) {
      // Work stopped because its client left is not a failure: the span says so and keeps its status (0825).
      if (isCancellation(error)) {
        if (!ended) attributes[CANCELLED] = true;
        return;
      }
      const type = error instanceof Error ? error.name : typeof error;
      const message = safeText(error instanceof Error ? error.message : String(error));
      const eventAttributes: Attributes = { "exception.type": type, "exception.message": message };
      if (error instanceof Error && error.stack !== undefined) {
        eventAttributes["exception.stacktrace"] = safeText(error.stack);
      }
      addEvent("exception", eventAttributes);
      status = { code: 2, message };
    },
    setStatus(code, message) {
      status = message === undefined ? { code } : { code, message: safeText(message) };
    },
    updateName(next) {
      if (!ended) spanName = next;
    },
    end(endTime = now()) {
      if (ended) return;
      ended = true;
      active.onEnd({
        traceId,
        spanId: context.spanId,
        parentSpanId: parent?.spanId ?? null,
        traceState: context.traceState,
        name: spanName,
        kind: options.kind ?? SpanKind.internal,
        startTime,
        endTime,
        attributes,
        events,
        links,
        status,
        ...(options.scope === undefined ? {} : { scope: options.scope }),
      });
    },
  };
}

/**
 * Runs `fn` with `span` as the current span.
 *
 * @example
 * ```ts
 * await runInSpan(span, () => handler());
 * ```
 */
export function runInSpan<T>(span: Span | undefined, fn: () => T): T {
  return current.run(span, fn);
}

/**
 * Makes `span` the current span for the rest of this async flow. Used by the request hook, which cannot wrap the
 * hooks that run after it; `undefined` clears what an earlier request on the same flow set.
 *
 * @example
 * ```ts
 * enterSpan(requestSpan);
 * ```
 */
export function enterSpan(span: Span | undefined): void {
  current.enterWith(span);
}

/**
 * Runs `fn` so that a span it makes current with {@link enterSpan} does not leak to the caller: the in-process
 * dispatch of a same-origin `fetch` line runs the app's whole request pipeline inside the page's request.
 *
 * @example
 * ```ts
 * const response = await isolated(() => app.handle(request));
 * ```
 */
export function isolated<T>(fn: () => T): T {
  // Bun's `run` does not undo an `enterWith` made inside it (measured on 1.5.0), so the store is put back by hand
  // once `fn` returns; the caller's `await` then resumes with its own span.
  const saved = current.getStore();
  try {
    return fn();
  } finally {
    current.enterWith(saved);
  }
}

/**
 * Runs `fn` in a new child span of the current span and ends it when `fn` settles; a throw marks it failed and is
 * rethrown. While tracing is off it only calls `fn`.
 *
 * @example
 * ```ts
 * const rows = await withSpan("SELECT users", { kind: SpanKind.client }, () => driver.all(text, params));
 * ```
 */
export async function withSpan<T>(
  name: string,
  options: StartSpanOptions,
  fn: (span: Span | undefined) => T | Promise<T>,
): Promise<T> {
  const span = startSpan(name, options);
  if (span === undefined) return fn(undefined);
  try {
    return await current.run(span, () => fn(span));
  } catch (error) {
    span.recordError(error);
    throw error;
  } finally {
    span.end();
  }
}

/**
 * A URL's query with the values of secret parameter names (token, password, ...) replaced, for `url.query` and
 * `url.full`.
 *
 * @example
 * ```ts
 * redactedQuery("?page=2&token=abc"); // "page=2&token=[redacted]"
 * ```
 */
export function redactedQuery(search: string): string {
  if (search === "" || search === "?") return "";
  const params = new URLSearchParams(search);
  const out: string[] = [];
  params.forEach((value, key) => {
    out.push(`${encodeURIComponent(key)}=${isSecret(key) ? REDACTED : encodeURIComponent(value)}`);
  });
  return cut(out.join("&"));
}
