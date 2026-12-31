/**
 * The parts of `@opentelemetry/api` 1.x the bridge implements and calls (decision 0830), written out as structural
 * types: the package is an optional peer, so no Whippet source may name it in a type an app's compiler would have to
 * resolve. `test/telemetry/otel-api.test.ts` checks that these match the real package.
 */

/**
 * An immutable map of values carried through an async flow (`Context` in the API).
 *
 * @example
 * ```ts
 * const span = context.getValue(SPAN_KEY);
 * ```
 */
export interface OtelContext {
  getValue(key: symbol): unknown;
  setValue(key: symbol, value: unknown): OtelContext;
  deleteValue(key: symbol): OtelContext;
}

/**
 * Vendor data of a trace (`TraceState` in the API).
 *
 * @example
 * ```ts
 * state.serialize(); // "congo=t61rcWkgMzE"
 * ```
 */
export interface OtelTraceState {
  set(key: string, value: string): OtelTraceState;
  unset(key: string): OtelTraceState;
  get(key: string): string | undefined;
  serialize(): string;
}

/**
 * Where a span sits in a trace, as the API carries it (`SpanContext`).
 *
 * @example
 * ```ts
 * const sampled = (spanContext.traceFlags & 1) === 1;
 * ```
 */
export interface OtelSpanContext {
  traceId: string;
  spanId: string;
  isRemote?: boolean;
  traceFlags: number;
  traceState?: OtelTraceState;
}

/**
 * An attribute value of the API; arrays may hold `null` and `undefined`, which OTLP has no place for.
 *
 * @example
 * ```ts
 * const value: OtelAttributeValue = ["a", null];
 * ```
 */
export type OtelAttributeValue =
  | string
  | number
  | boolean
  | (null | undefined | string)[]
  | (null | undefined | number)[]
  | (null | undefined | boolean)[];

/**
 * Attributes of the API: values may be `undefined`, which drops them.
 *
 * @example
 * ```ts
 * const attributes: OtelAttributes = { "db.system.name": "postgresql" };
 * ```
 */
export type OtelAttributes = Record<string, OtelAttributeValue | undefined>;

/**
 * A time of the API: `[seconds, nanoseconds]`, milliseconds (since the epoch, or since `performance.timeOrigin`
 * when smaller) or a `Date`.
 *
 * @example
 * ```ts
 * const at: OtelTimeInput = Date.now();
 * ```
 */
export type OtelTimeInput = [number, number] | number | Date;

/**
 * A link to another span.
 *
 * @example
 * ```ts
 * const link: OtelLink = { context: other.spanContext(), attributes: { "app.reason": "retry" } };
 * ```
 */
export interface OtelLink {
  context: OtelSpanContext;
  attributes?: OtelAttributes;
  droppedAttributesCount?: number;
}

/**
 * What `recordException` takes: a string or anything with a code, name or message.
 *
 * @example
 * ```ts
 * span.recordException(new Error("timed out"));
 * ```
 */
export type OtelException = string | { code?: string | number; message?: string; name?: string; stack?: string };

/**
 * A span of the API.
 *
 * @example
 * ```ts
 * span.setAttribute("app.items", 3).end();
 * ```
 */
export interface OtelSpan {
  spanContext(): OtelSpanContext;
  setAttribute(key: string, value: OtelAttributeValue): this;
  setAttributes(attributes: OtelAttributes): this;
  addEvent(name: string, attributesOrStartTime?: OtelAttributes | OtelTimeInput, startTime?: OtelTimeInput): this;
  addLink(link: OtelLink): this;
  addLinks(links: OtelLink[]): this;
  setStatus(status: { code: number; message?: string }): this;
  updateName(name: string): this;
  end(endTime?: OtelTimeInput): void;
  isRecording(): boolean;
  recordException(exception: OtelException, time?: OtelTimeInput): void;
}

/**
 * Options of `startSpan`.
 *
 * @example
 * ```ts
 * tracer.startSpan("SELECT users", { kind: 2, attributes: { "db.system.name": "sqlite" } });
 * ```
 */
export interface OtelSpanOptions {
  /** 0 internal, 1 server, 2 client, 3 producer, 4 consumer: one less than OTLP's numbers. */
  kind?: number;
  attributes?: OtelAttributes;
  links?: OtelLink[];
  startTime?: OtelTimeInput;
  root?: boolean;
}

/**
 * A tracer of the API.
 *
 * @example
 * ```ts
 * tracer.startActiveSpan("price cart", (span) => { price(); span.end(); });
 * ```
 */
export interface OtelTracer {
  startSpan(name: string, options?: OtelSpanOptions, context?: OtelContext): OtelSpan;
  startActiveSpan<F extends (span: OtelSpan) => unknown>(name: string, fn: F): ReturnType<F>;
  startActiveSpan<F extends (span: OtelSpan) => unknown>(name: string, options: OtelSpanOptions, fn: F): ReturnType<F>;
  startActiveSpan<F extends (span: OtelSpan) => unknown>(
    name: string,
    options: OtelSpanOptions,
    context: OtelContext,
    fn: F,
  ): ReturnType<F>;
}

/**
 * Hands out tracers by library name and version.
 *
 * @example
 * ```ts
 * const tracer = provider.getTracer("my-library", "1.2.0");
 * ```
 */
export interface OtelTracerProvider {
  getTracer(name: string, version?: string, options?: { schemaUrl?: string }): OtelTracer;
}

/**
 * Undoes an `attach`.
 *
 * @example
 * ```ts
 * const token = manager.attach(next);
 * token.dispose();
 * ```
 */
export interface OtelContextToken {
  dispose(): void;
}

/**
 * Keeps the active context of each async flow.
 *
 * @example
 * ```ts
 * manager.with(context, () => work());
 * ```
 */
export interface OtelContextManager {
  active(): OtelContext;
  with<A extends unknown[], F extends (...args: A) => ReturnType<F>>(
    context: OtelContext,
    fn: F,
    thisArg?: ThisParameterType<F>,
    ...args: A
  ): ReturnType<F>;
  bind<T>(context: OtelContext, target: T): T;
  enable(): this;
  disable(): this;
  attach(context: OtelContext): OtelContextToken;
}

/**
 * Reads header values from a carrier.
 *
 * @example
 * ```ts
 * getter.get(headers, "traceparent");
 * ```
 */
export interface OtelGetter<Carrier> {
  keys(carrier: Carrier): string[];
  get(carrier: Carrier, key: string): undefined | string | string[];
}

/**
 * Writes header values to a carrier.
 *
 * @example
 * ```ts
 * setter.set(headers, "traceparent", value);
 * ```
 */
export interface OtelSetter<Carrier> {
  set(carrier: Carrier, key: string, value: string): void;
}

/**
 * Writes and reads trace context on carriers such as headers.
 *
 * @example
 * ```ts
 * propagator.inject(context.active(), headers, setter);
 * ```
 */
export interface OtelPropagator {
  inject<Carrier>(context: OtelContext, carrier: Carrier, setter: OtelSetter<Carrier>): void;
  extract<Carrier>(context: OtelContext, carrier: Carrier, getter: OtelGetter<Carrier>): OtelContext;
  fields(): string[];
}

/**
 * The members of the `@opentelemetry/api` module the bridge uses.
 *
 * @example
 * ```ts
 * const api = (await import("@opentelemetry/api")) as OtelApi;
 * ```
 */
export interface OtelApi {
  readonly ROOT_CONTEXT: OtelContext;
  readonly INVALID_SPAN_CONTEXT: OtelSpanContext;
  createTraceState(raw?: string): OtelTraceState;
  readonly trace: {
    setGlobalTracerProvider(provider: OtelTracerProvider): boolean;
    wrapSpanContext(spanContext: OtelSpanContext): OtelSpan;
    disable(): void;
  };
  readonly context: {
    setGlobalContextManager(manager: OtelContextManager): boolean;
    disable(): void;
  };
  readonly propagation: {
    setGlobalPropagator(propagator: OtelPropagator): boolean;
    disable(): void;
  };
}
