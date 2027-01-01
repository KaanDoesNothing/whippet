/**
 * The `@opentelemetry/api` bridge (decisions 0830 to 0832): a tracer provider, a context manager and a propagator
 * over Whippet's own tracer, so spans made through the API are Whippet spans, in the current request's trace.
 *
 * Whippet's current span stays the one source of truth: the context manager keeps the API's `Context` (baggage,
 * suppressed tracing, other keys) in its own AsyncLocalStorage and puts Whippet's current span in it on every
 * `active()`, so a span started by Whippet's `withSpan` is what `trace.getActiveSpan()` sees, and `context.with` of a
 * context holding an API span makes that span Whippet's current one.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { formatBaggage, parseBaggage, type BaggageMember } from "./baggage";
import { formatTraceparent, parseTraceparent, parseTracestate, type SpanContext } from "./context";
import {
  activeSpan,
  enterSpan,
  now,
  runInSpan,
  safeText,
  startSpan,
  type AttributeValue,
  type Attributes,
  type Span,
} from "./tracer";
import type {
  OtelApi,
  OtelBaggage,
  OtelContext,
  OtelContextManager,
  OtelException,
  OtelLink,
  OtelPropagator,
  OtelSpan,
  OtelSpanContext,
  OtelSpanOptions,
  OtelTimeInput,
  OtelTracer,
  OtelTracerProvider,
} from "./otel-types";

/** The key of the span in a `Context`; the API makes it with `Symbol.for`, so every copy of the API shares it. */
export const SPAN_KEY = Symbol.for("OpenTelemetry Context Key SPAN");
/** Set by `suppressTracing()` of `@opentelemetry/core`, such as around an exporter's own requests. */
export const SUPPRESS_KEY = Symbol.for("OpenTelemetry SDK Context Key SUPPRESS_TRACING");

/**
 * The three globals the bridge registers.
 *
 * @example
 * ```ts
 * const bridge = createBridge(api);
 * api.trace.setGlobalTracerProvider(bridge.provider);
 * ```
 */
export interface OtelBridge {
  readonly provider: OtelTracerProvider;
  readonly contextManager: OtelContextManager;
  readonly propagator: OtelPropagator;
  /** Whippet's span context of the span in `context` (the active one by default), for log records. */
  spanContextOf(context?: OtelContext): SpanContext | undefined;
  /** Starts a request's flow with the baggage of its `baggage` header, or none (decision 0857). */
  enterRequest(headers: Pick<Headers, "get">): void;
  /** Sets `baggage` on outgoing headers from the active context, unless the caller set it. */
  injectBaggage(headers: Headers): void;
  /** Runs `fn` and puts the flow's API context back after, as `isolated` of the tracer does for its span. */
  isolated<T>(fn: () => T): T;
}

/**
 * The entries of the API's baggage as Whippet's.
 *
 * @example
 * ```ts
 * membersOf(propagation.getActiveBaggage()); // [{ key: "tenant", value: "acme" }]
 * ```
 */
export function membersOf(baggage: OtelBaggage | undefined): BaggageMember[] {
  return (baggage?.getAllEntries() ?? []).map(([key, entry]) => {
    const metadata = entry.metadata?.toString() ?? "";
    return metadata === "" ? { key, value: entry.value } : { key, value: entry.value, metadata };
  });
}

/**
 * A time of the API in milliseconds since the epoch, as `@opentelemetry/core` reads it: a number smaller than
 * `performance.timeOrigin` counts from it, like `performance.now()`.
 *
 * @example
 * ```ts
 * millisOf([1700000000, 500_000_000]); // 1700000000500
 * ```
 */
export function millisOf(time: OtelTimeInput): number {
  if (time instanceof Date) return time.getTime();
  if (Array.isArray(time)) return time[0] * 1000 + time[1] / 1e6;
  return time < performance.timeOrigin ? performance.timeOrigin + time : time;
}

function valueOf(value: unknown): AttributeValue | undefined {
  if (typeof value === "string" || typeof value === "boolean") return value;
  // JSON has no infinities or NaN, so OTLP/JSON could not carry them as numbers.
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (!Array.isArray(value)) return undefined;
  // OTLP arrays have no empty entries and one type: `null`s are dropped, a mixed array is dropped whole.
  const items: unknown[] = value.filter((item) => item !== null && item !== undefined);
  const type = typeof items[0];
  if (!items.every((item) => typeof item === type)) return undefined;
  if (type === "string") return items.filter((item) => typeof item === "string");
  if (type === "number") return items.filter((item) => typeof item === "number");
  if (type === "boolean") return items.filter((item) => typeof item === "boolean");
  return items.length === 0 ? [] : undefined;
}

/**
 * The API's attributes as Whippet's: `undefined` and `null` dropped, as are values OTLP cannot carry.
 *
 * @example
 * ```ts
 * attributesOf({ a: 1, b: undefined, c: ["x", null] }); // { a: 1, c: ["x"] }
 * ```
 */
export function attributesOf(attributes: Readonly<Record<string, unknown>> | undefined): Attributes {
  const out: Attributes = {};
  for (const [key, value] of Object.entries(attributes ?? {})) {
    const checked = valueOf(value);
    if (checked !== undefined) out[key] = checked;
  }
  return out;
}

/**
 * The attributes of an `exception` event as the semantic conventions name them, credentials removed, or `null` when
 * there is neither a type nor a message (the SDK records nothing then either).
 *
 * @example
 * ```ts
 * exceptionAttributes(new TypeError("bad")); // { "exception.type": "TypeError", "exception.message": "bad", ... }
 * ```
 */
export function exceptionAttributes(exception: OtelException): Attributes | null {
  const out: Attributes = {};
  if (typeof exception === "string") {
    out["exception.message"] = safeText(exception);
  } else {
    const type = exception.code ?? exception.name;
    if (type !== undefined && type !== "") out["exception.type"] = String(type);
    if (exception.message !== undefined && exception.message !== "") {
      out["exception.message"] = safeText(exception.message);
    }
    if (exception.stack !== undefined && exception.stack !== "")
      out["exception.stacktrace"] = safeText(exception.stack);
  }
  return out["exception.type"] === undefined && out["exception.message"] === undefined ? null : out;
}

const KINDS = [1, 2, 3, 4, 5] as const;

/** Whippet's span context of an API one; the API keeps the trace state as an object. */
function contextOf(spanContext: OtelSpanContext): SpanContext {
  const state = spanContext.traceState?.serialize() ?? "";
  return {
    traceId: spanContext.traceId,
    spanId: spanContext.spanId,
    sampled: (spanContext.traceFlags & 1) === 1,
    traceState: state === "" ? null : state,
  };
}

const isValid = (spanContext: OtelSpanContext): boolean =>
  /^[0-9a-f]{32}$/.test(spanContext.traceId) &&
  /^[0-9a-f]{16}$/.test(spanContext.spanId) &&
  !/^0+$/.test(spanContext.traceId) &&
  !/^0+$/.test(spanContext.spanId);

/** A header value a getter returned: one line, or several joined as they would arrive in one header (0721). */
const headerOf = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value.join(",") : value;

/**
 * The tracer provider, context manager and propagator over Whippet's tracer, for the module `api` (the app's copy of
 * `@opentelemetry/api`, loaded only when the bridge is on).
 *
 * @example
 * ```ts
 * const bridge = createBridge(await import("@opentelemetry/api"));
 * ```
 */
export function createBridge(api: OtelApi): OtelBridge {
  /** The API's context of each async flow; its span is reconciled with Whippet's current span on read. */
  const contexts = new AsyncLocalStorage<OtelContext | undefined>();
  /** One API span per Whippet span, so `getActiveSpan()` returns the same object every time. */
  const toApi = new WeakMap<Span, OtelSpan>();
  /** The Whippet span behind an API span: its own, or a stand-in carrying a foreign span's ids. */
  const toWhippet = new WeakMap<object, Span>();
  /** The context `active()` returns when a flow has only a Whippet span, kept so it is not rebuilt on every read. */
  const rootFor = new WeakMap<Span, OtelContext>();
  const invalid = api.trace.wrapSpanContext(api.INVALID_SPAN_CONTEXT);

  /** Whippet's span for the span in an API context: `undefined` for none or an invalid one. */
  function whippetOf(value: unknown): Span | undefined {
    if (typeof value !== "object" || value === null) return undefined;
    const known = toWhippet.get(value);
    if (known !== undefined) return known;
    if (!("spanContext" in value) || typeof value.spanContext !== "function") return undefined;
    // A span of another source, such as the one `trace.setSpanContext` wraps around an extracted parent: Whippet's
    // spans made under it get its ids through a stand-in that records nothing.
    const foreign: unknown = Reflect.apply(value.spanContext, value, []);
    if (typeof foreign !== "object" || foreign === null || !("traceId" in foreign)) return undefined;
    const spanContext = foreign as OtelSpanContext; // Checked to be an object with a traceId; the API's contract.
    if (!isValid(spanContext)) return undefined;
    const standIn = standInFor(contextOf(spanContext));
    toWhippet.set(value, standIn);
    // The API span itself is what the flow then reports as active, not a new wrapper.
    toApi.set(standIn, value as OtelSpan); // A span by the API's contract: it has `spanContext()`.
    return standIn;
  }

  function apiOf(span: Span): OtelSpan {
    const known = toApi.get(span);
    if (known !== undefined) return known;
    const made = apiSpan(span);
    toApi.set(span, made);
    toWhippet.set(made, span);
    return made;
  }

  function apiSpan(span: Span): OtelSpan {
    const state = span.context.traceState;
    const spanContext: OtelSpanContext = {
      traceId: span.context.traceId,
      spanId: span.context.spanId,
      traceFlags: span.context.sampled ? 1 : 0,
      isRemote: false,
      ...(state === null ? {} : { traceState: api.createTraceState(state) }),
    };
    let ended = false;
    let status = 0;
    const self: OtelSpan = {
      spanContext: () => spanContext,
      setAttribute(key, value) {
        const checked = valueOf(value);
        if (checked !== undefined) span.setAttribute(key, checked);
        return self;
      },
      setAttributes(attributes) {
        for (const [key, value] of Object.entries(attributesOf(attributes))) span.setAttribute(key, value);
        return self;
      },
      addEvent(name, attributesOrTime, time) {
        const isTime =
          typeof attributesOrTime === "number" || Array.isArray(attributesOrTime) || attributesOrTime instanceof Date;
        const at = isTime ? attributesOrTime : time;
        span.addEvent(name, isTime ? {} : attributesOf(attributesOrTime), at === undefined ? now() : millisOf(at));
        return self;
      },
      addLink(link) {
        addLinks(span, [link]);
        return self;
      },
      addLinks(links) {
        addLinks(span, links);
        return self;
      },
      setStatus({ code, message }) {
        // As the SDK: unset changes nothing and ok is final; only an error keeps a message.
        if (ended || code === 0 || status === 1 || (code !== 1 && code !== 2)) return self;
        status = code;
        if (code === 2 && typeof message === "string") span.setStatus(code, message);
        else span.setStatus(code);
        return self;
      },
      updateName(name) {
        span.updateName(name);
        return self;
      },
      end(endTime) {
        if (ended) return;
        ended = true;
        span.end(endTime === undefined ? now() : millisOf(endTime));
      },
      isRecording: () => span.recording && !ended,
      recordException(exception, time) {
        const attributes = exceptionAttributes(exception);
        if (attributes !== null) span.addEvent("exception", attributes, time === undefined ? now() : millisOf(time));
      },
    };
    return self;
  }

  function addLinks(span: Span, links: readonly OtelLink[]): void {
    for (const link of links) {
      if (isValid(link.context)) span.addLink(contextOf(link.context), attributesOf(link.attributes));
    }
  }

  const contextManager: OtelContextManager = {
    active() {
      const stored = contexts.getStore();
      const current = activeSpan();
      if (stored === undefined) {
        if (current === undefined) return api.ROOT_CONTEXT;
        let root = rootFor.get(current);
        if (root === undefined) {
          root = api.ROOT_CONTEXT.setValue(SPAN_KEY, apiOf(current));
          rootFor.set(current, root);
        }
        return root;
      }
      // Whippet moved on (a `withSpan` inside `context.with`, a new request on a reused flow): its span wins.
      if (whippetOf(stored.getValue(SPAN_KEY)) === current) return stored;
      return current === undefined ? stored.deleteValue(SPAN_KEY) : stored.setValue(SPAN_KEY, apiOf(current));
    },
    with(context, fn, thisArg, ...args) {
      const span = whippetOf(context.getValue(SPAN_KEY));
      return runInSpan(span, () => contexts.run(context, () => fn.call(thisArg, ...args)));
    },
    bind(context, target) {
      if (typeof target !== "function") return target;
      const fn: (...args: unknown[]) => unknown = target as (...args: unknown[]) => unknown; // Checked just above.
      const bound = function (this: unknown, ...args: unknown[]): unknown {
        return contextManager.with(context, () => fn.apply(this, args));
      };
      return bound as typeof target; // Same call signature: it forwards `this` and the arguments.
    },
    attach(context) {
      const savedSpan = activeSpan();
      const savedContext = contexts.getStore();
      enterSpan(whippetOf(context.getValue(SPAN_KEY)));
      contexts.enterWith(context);
      return {
        dispose() {
          enterSpan(savedSpan);
          contexts.enterWith(savedContext);
        },
      };
    },
    enable() {
      return contextManager;
    },
    // The same bridge is registered again after a restart (libraries keep the tracers they took), so disabling
    // keeps the store usable; once unregistered, nothing reaches it through the API anyway.
    disable() {
      return contextManager;
    },
  };

  function tracer(name: string, version: string | undefined): OtelTracer {
    const scope = version === undefined || version === "" ? { name } : { name, version };
    function start(spanName: string, options: OtelSpanOptions = {}, context?: OtelContext): OtelSpan {
      const from = context ?? contextManager.active();
      if (from.getValue(SUPPRESS_KEY) === true) return invalid;
      const parent = options.root === true ? undefined : whippetOf(from.getValue(SPAN_KEY));
      const span = startSpan(spanName, {
        kind: KINDS[options.kind ?? 0] ?? 1,
        attributes: attributesOf(options.attributes),
        parent: parent ?? null,
        scope,
        ...(options.startTime === undefined ? {} : { startTime: millisOf(options.startTime) }),
      });
      // Tracing turned off after the bridge was registered: the API's spans record nothing, as with no SDK.
      if (span === undefined) return invalid;
      if (options.links !== undefined) addLinks(span, options.links);
      return apiOf(span);
    }
    function startActiveSpan<F extends (span: OtelSpan) => unknown>(
      spanName: string,
      ...rest: [F] | [OtelSpanOptions, F] | [OtelSpanOptions, OtelContext, F]
    ): ReturnType<F> {
      const [options, context, fn] =
        rest.length === 1 ? [undefined, undefined, rest[0]] : rest.length === 2 ? [rest[0], undefined, rest[1]] : rest;
      const from = context ?? contextManager.active();
      const span = start(spanName, options, from);
      return contextManager.with(from.setValue(SPAN_KEY, span), () => fn(span) as ReturnType<F>); // `fn`'s own result.
    }
    return { startSpan: start, startActiveSpan };
  }

  const tracers = new Map<string, OtelTracer>();
  const provider: OtelTracerProvider = {
    getTracer(name, version) {
      const key = `${name}\n${version ?? ""}`;
      let found = tracers.get(key);
      if (found === undefined) {
        found = tracer(name === "" ? "unknown" : name, version);
        tracers.set(key, found);
      }
      return found;
    },
  };

  /** The API's baggage of Whippet's entries (`Object.fromEntries`, so a `__proto__` key stays an entry). */
  const apiBaggage = (members: readonly BaggageMember[]): OtelBaggage =>
    api.propagation.createBaggage(
      Object.fromEntries(
        members.map((member) => [
          member.key,
          member.metadata === undefined
            ? { value: member.value }
            : { value: member.value, metadata: api.baggageEntryMetadataFromString(member.metadata) },
        ]),
      ),
    );

  /** `context` with the baggage of a header value; unchanged when it has no valid entry. */
  function withBaggage(context: OtelContext, header: string | undefined | null): OtelContext {
    const members = parseBaggage(header);
    return members.length === 0 ? context : api.propagation.setBaggage(context, apiBaggage(members));
  }

  // The W3C trace context and baggage propagators in one, as the SDK's default composite propagator.
  const propagator: OtelPropagator = {
    inject(context, carrier, setter) {
      if (context.getValue(SUPPRESS_KEY) === true) return;
      const baggage = formatBaggage(membersOf(api.propagation.getBaggage(context)));
      if (baggage !== null) setter.set(carrier, "baggage", baggage);
      const span = whippetOf(context.getValue(SPAN_KEY));
      if (span === undefined) return;
      setter.set(carrier, "traceparent", formatTraceparent(span.context));
      if (span.context.traceState !== null) setter.set(carrier, "tracestate", span.context.traceState);
    },
    extract(given, carrier, getter) {
      const context = withBaggage(given, headerOf(getter.get(carrier, "baggage")));
      const parent = parseTraceparent(headerOf(getter.get(carrier, "traceparent")));
      if (parent === null) return context;
      const state = parseTracestate(headerOf(getter.get(carrier, "tracestate")));
      const remote: OtelSpanContext = {
        traceId: parent.traceId,
        spanId: parent.spanId,
        traceFlags: parent.sampled ? 1 : 0,
        isRemote: true,
        ...(state === null ? {} : { traceState: api.createTraceState(state) }),
      };
      return context.setValue(SPAN_KEY, api.trace.wrapSpanContext(remote));
    },
    fields: () => ["traceparent", "tracestate", "baggage"],
  };

  return {
    provider,
    contextManager,
    propagator,
    spanContextOf(context) {
      return whippetOf((context ?? contextManager.active()).getValue(SPAN_KEY))?.context;
    },
    enterRequest(headers) {
      // Always entered, also without baggage: a flow reused from an earlier request must not keep its baggage.
      const context = withBaggage(api.ROOT_CONTEXT, headers.get("baggage"));
      contexts.enterWith(context === api.ROOT_CONTEXT ? undefined : context);
    },
    injectBaggage(headers) {
      if (headers.has("baggage")) return;
      const context = contextManager.active();
      if (context.getValue(SUPPRESS_KEY) === true) return;
      const baggage = formatBaggage(membersOf(api.propagation.getBaggage(context)));
      if (baggage !== null) headers.set("baggage", baggage);
    },
    isolated(fn) {
      // Bun's `run` does not undo an `enterWith` made inside it (see `isolated` in tracer.ts).
      const saved = contexts.getStore();
      try {
        return fn();
      } finally {
        contexts.enterWith(saved);
      }
    },
  };
}

/** A Whippet span that records nothing and carries `context`, standing in for a span Whippet did not make. */
function standInFor(context: SpanContext): Span {
  return {
    context,
    recording: false,
    setAttribute: () => undefined,
    addEvent: () => undefined,
    addLink: () => undefined,
    recordError: () => undefined,
    setStatus: () => undefined,
    updateName: () => undefined,
    end: () => undefined,
  };
}
