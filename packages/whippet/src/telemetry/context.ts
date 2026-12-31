/**
 * W3C Trace Context (decision 0721): parsing and writing the `traceparent` and `tracestate` headers, and the ids of
 * traces and spans. Follows https://www.w3.org/TR/trace-context/ as of 2026: an invalid `traceparent` restarts the
 * trace and drops `tracestate`; a higher version is read at the fixed positions of version `00`.
 */

/**
 * Where a span sits in a trace: the ids, whether the trace is sampled, and the vendor `tracestate` carried along.
 *
 * @example
 * ```ts
 * const parent: SpanContext = { traceId: "4bf92f3577b34da6a3ce929d0e0e4736", spanId: "00f067aa0ba902b7", sampled: true, traceState: null };
 * ```
 */
export interface SpanContext {
  /** 32 lowercase hex characters, not all zero. */
  readonly traceId: string;
  /** 16 lowercase hex characters, not all zero. */
  readonly spanId: string;
  readonly sampled: boolean;
  /** The validated `tracestate` header, or `null`. */
  readonly traceState: string | null;
}

const ZERO_TRACE = "0".repeat(32);
const ZERO_SPAN = "0".repeat(16);

const isLowerHex = (text: string): boolean => /^[0-9a-f]*$/.test(text);

function randomHex(bytes: number): string {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return Buffer.from(values).toString("hex");
}

/**
 * A new random trace id: 16 bytes as 32 lowercase hex characters, never all zero.
 *
 * @example
 * ```ts
 * randomTraceId(); // "4bf92f3577b34da6a3ce929d0e0e4736"
 * ```
 */
export function randomTraceId(): string {
  const id = randomHex(16);
  return id === ZERO_TRACE ? randomTraceId() : id;
}

/**
 * A new random span id: 8 bytes as 16 lowercase hex characters, never all zero.
 *
 * @example
 * ```ts
 * randomSpanId(); // "00f067aa0ba902b7"
 * ```
 */
export function randomSpanId(): string {
  const id = randomHex(8);
  return id === ZERO_SPAN ? randomSpanId() : id;
}

/**
 * The trace id of a request id (a UUID): its 32 hex digits, so a trace started by Whippet has the id the error page
 * shows (decision 0723). `null` when `id` is not a UUID.
 *
 * @example
 * ```ts
 * traceIdOf("3f2b8c1e-5a6d-4e7f-8a9b-0c1d2e3f4a5b"); // "3f2b8c1e5a6d4e7f8a9b0c1d2e3f4a5b"
 * ```
 */
export function traceIdOf(id: string): string | null {
  const hex = id.toLowerCase().replaceAll("-", "");
  return hex.length === 32 && isLowerHex(hex) && hex !== ZERO_TRACE ? hex : null;
}

/**
 * Reads a `traceparent` header. `null` for a missing or invalid one, which restarts the trace: a version other
 * than two hex digits or `ff`, a version `00` header that is not exactly 55 characters, a higher version whose
 * fields are not where version `00` puts them, upper-case hex, or an all-zero trace or parent id.
 *
 * @example
 * ```ts
 * parseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01");
 * // { traceId: "4bf9...", spanId: "00f0...", sampled: true }
 * ```
 */
export function parseTraceparent(
  value: string | null | undefined,
): { readonly traceId: string; readonly spanId: string; readonly sampled: boolean } | null {
  if (value === null || value === undefined) return null;
  const text = value.trim();
  if (text.length < 55) return null;
  const version = text.slice(0, 2);
  if (!isLowerHex(version) || version === "ff" || text[2] !== "-") return null;
  // Version 00 is exactly 55 characters; a later version may add fields after another dash.
  if (version === "00" ? text.length !== 55 : text.length > 55 && text[55] !== "-") return null;
  const traceId = text.slice(3, 35);
  const spanId = text.slice(36, 52);
  const flags = text.slice(53, 55);
  if (text[35] !== "-" || text[52] !== "-") return null;
  if (!isLowerHex(traceId) || !isLowerHex(spanId) || !isLowerHex(flags)) return null;
  if (traceId === ZERO_TRACE || spanId === ZERO_SPAN) return null;
  // Only the lowest bit (sampled) is defined; the others are read with a mask, never as a number.
  return { traceId, spanId, sampled: (Number.parseInt(flags, 16) & 1) === 1 };
}

/**
 * Writes a version `00` `traceparent` header value. Reserved flag bits are always zero.
 *
 * @example
 * ```ts
 * formatTraceparent({ traceId, spanId, sampled: true }); // "00-<traceId>-<spanId>-01"
 * ```
 */
export function formatTraceparent(context: Pick<SpanContext, "traceId" | "spanId" | "sampled">): string {
  return `00-${context.traceId}-${context.spanId}-${context.sampled ? "01" : "00"}`;
}

const SIMPLE_KEY = /^[a-z0-9][_0-9a-z\-*/]{0,255}$/;
const TENANT_KEY = /^[a-z0-9][_0-9a-z\-*/]{0,240}@[a-z][_0-9a-z\-*/]{0,13}$/;
// Printable ASCII except `,` and `=`; spaces allowed inside but not at the end.
const VALUE = /^[\x20-\x2b\x2d-\x3c\x3e-\x7e]{0,255}[\x21-\x2b\x2d-\x3c\x3e-\x7e]$/;
const MAX_MEMBERS = 32;
const MAX_LENGTH = 512;

/**
 * Reads a `tracestate` header (several header lines arrive joined by commas). `null` when it is missing, empty or
 * invalid: more than 32 members, a malformed key or value, or a key given twice; the whole header is dropped then.
 * A header over 512 characters loses members over 128 characters first, then members from the end.
 *
 * @example
 * ```ts
 * parseTracestate("congo=t61rcWkgMzE, rojo=00f067aa0ba902b7"); // "congo=t61rcWkgMzE,rojo=00f067aa0ba902b7"
 * ```
 */
export function parseTracestate(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const members = value
    .split(",")
    .map((member) => member.replace(/^[ \t]+|[ \t]+$/g, ""))
    .filter((member) => member !== "");
  if (members.length === 0 || members.length > MAX_MEMBERS) return null;
  const keys = new Set<string>();
  for (const member of members) {
    const at = member.indexOf("=");
    if (at <= 0) return null;
    const key = member.slice(0, at);
    if (!(SIMPLE_KEY.test(key) || TENANT_KEY.test(key)) || !VALUE.test(member.slice(at + 1)) || keys.has(key)) {
      return null;
    }
    keys.add(key);
  }
  let kept = members;
  if (kept.join(",").length > MAX_LENGTH) kept = kept.filter((member) => member.length <= 128);
  while (kept.join(",").length > MAX_LENGTH) kept = kept.slice(0, -1);
  return kept.length === 0 ? null : kept.join(",");
}

/**
 * The remote parent a request or job names, or `null` (a new trace). `tracestate` is read only when `traceparent`
 * is valid.
 *
 * @example
 * ```ts
 * const parent = extractContext(request.headers);
 * ```
 */
export function extractContext(headers: Pick<Headers, "get">): SpanContext | null {
  const parent = parseTraceparent(headers.get("traceparent"));
  if (parent === null) return null;
  return { ...parent, traceState: parseTracestate(headers.get("tracestate")) };
}

/**
 * Sets `traceparent` (and `tracestate` when there is one) on outgoing headers, unless the caller already set
 * `traceparent` itself.
 *
 * @example
 * ```ts
 * injectContext(headers, span.context);
 * ```
 */
export function injectContext(headers: Headers, context: SpanContext): void {
  if (headers.has("traceparent")) return;
  headers.set("traceparent", formatTraceparent(context));
  if (context.traceState !== null) headers.set("tracestate", context.traceState);
}

/**
 * Whether a trace id is kept by a ratio sampler: the low 52 bits of the id, read as a fraction, are below `rate`.
 * Every process decides the same for the same trace.
 *
 * @example
 * ```ts
 * sampledByRatio("4bf92f3577b34da6a3ce929d0e0e4736", 0.25);
 * ```
 */
export function sampledByRatio(traceId: string, rate: number): boolean {
  if (rate >= 1) return true;
  if (rate <= 0) return false;
  return Number.parseInt(traceId.slice(19), 16) / 2 ** 52 < rate;
}
