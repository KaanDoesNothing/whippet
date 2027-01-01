/**
 * The W3C `baggage` header (decision 0857): parsed into entries on the way in and written from them on the way out,
 * within the specification's limits of 64 list-members and 8192 bytes. Whippet never turns baggage into span
 * attributes by itself: it comes from the caller, and may carry user data.
 */

/**
 * One entry of baggage: a key, its (decoded) value, and the properties after it, kept as written.
 *
 * @example
 * ```ts
 * const entry: BaggageMember = { key: "tenant", value: "acme corp", metadata: "ttl=60" };
 * ```
 */
export interface BaggageMember {
  readonly key: string;
  readonly value: string;
  readonly metadata?: string;
}

/** Most list-members a `baggage` header carries (W3C Baggage, "Limits"). */
export const MAX_BAGGAGE_MEMBERS = 64;
/** Most bytes of a `baggage` header (W3C Baggage, "Limits"). */
export const MAX_BAGGAGE_BYTES = 8192;

// `token` of RFC 9110 for keys; `baggage-octet` (no spaces, quotes, commas, semicolons or backslashes) for values.
const KEY = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const VALUE = /^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*$/;

const bytes = (text: string): number => new TextEncoder().encode(text).length;

function member(text: string): BaggageMember | null {
  const [pair = "", ...properties] = text.split(";");
  const equals = pair.indexOf("=");
  if (equals < 0) return null;
  const key = pair.slice(0, equals).trim();
  const raw = pair.slice(equals + 1).trim();
  if (!KEY.test(key) || !VALUE.test(raw)) return null;
  let value: string;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const metadata = properties
    .map((property) => property.trim())
    .filter((property) => property !== "")
    .join(";");
  return metadata === "" ? { key, value } : { key, value, metadata };
}

/**
 * The entries of a `baggage` header. Invalid list-members are skipped; past 64 members or 8192 bytes the rest are
 * dropped, whole members only. A key given twice keeps its last value.
 *
 * @example
 * ```ts
 * parseBaggage("tenant=acme%20corp;ttl=60, plan=free");
 * // [{ key: "tenant", value: "acme corp", metadata: "ttl=60" }, { key: "plan", value: "free" }]
 * ```
 */
export function parseBaggage(header: string | null | undefined): BaggageMember[] {
  if (header === null || header === undefined) return [];
  const out = new Map<string, BaggageMember>();
  let size = 0;
  let count = 0;
  for (const text of header.split(",")) {
    const trimmed = text.trim();
    if (trimmed === "") continue;
    const parsed = member(trimmed);
    if (parsed === null) continue;
    size += bytes(trimmed) + (count === 0 ? 0 : 1);
    count += 1;
    if (count > MAX_BAGGAGE_MEMBERS || size > MAX_BAGGAGE_BYTES) break;
    out.delete(parsed.key);
    out.set(parsed.key, parsed);
  }
  return [...out.values()];
}

/**
 * Where baggage lives while the `@opentelemetry/api` bridge is registered: the API's context. Whippet keeps no
 * baggage of its own, so without the bridge requests and `fetch` neither read nor write the header.
 *
 * @example
 * ```ts
 * setBaggageCarrier({ enterRequest: bridge.enterRequest, injectBaggage: bridge.injectBaggage });
 * ```
 */
export interface BaggageCarrier {
  enterRequest(headers: Pick<Headers, "get">): void;
  injectBaggage(headers: Headers): void;
  /** Runs `fn` so that a request it starts in this process does not change the caller's baggage. */
  isolated<T>(fn: () => T): T;
}

let carrier: BaggageCarrier | null = null;

/**
 * Sets (or with `null` removes) what reads incoming and writes outgoing baggage; the bridge's registration calls it.
 *
 * @example
 * ```ts
 * setBaggageCarrier(null);
 * ```
 */
export function setBaggageCarrier(next: BaggageCarrier | null): void {
  carrier = next;
}

/**
 * Starts a request's flow with its baggage, when the bridge is registered.
 *
 * @example
 * ```ts
 * baggageIn(request.headers);
 * ```
 */
export function baggageIn(headers: Pick<Headers, "get">): void {
  carrier?.enterRequest(headers);
}

/**
 * Adds the current baggage to outgoing headers, when the bridge is registered and the caller did not set it.
 *
 * @example
 * ```ts
 * baggageOut(headers);
 * ```
 */
export function baggageOut(headers: Headers): void {
  carrier?.injectBaggage(headers);
}

/**
 * Runs an in-process dispatch so the request it starts keeps its baggage to itself, like `isolated` of the tracer.
 *
 * @example
 * ```ts
 * const response = await baggageIsolated(() => app.handle(request));
 * ```
 */
export function baggageIsolated<T>(fn: () => T): T {
  return carrier === null ? fn() : carrier.isolated(fn);
}

/**
 * A `baggage` header value for entries, or `null` when none fits. Values are percent-encoded; an entry with a key
 * that is not a token is skipped, and one that would pass 64 members or 8192 bytes is left out.
 *
 * @example
 * ```ts
 * formatBaggage([{ key: "tenant", value: "acme corp" }]); // "tenant=acme%20corp"
 * ```
 */
export function formatBaggage(members: Iterable<BaggageMember>): string | null {
  const out: string[] = [];
  let size = 0;
  for (const entry of members) {
    if (out.length >= MAX_BAGGAGE_MEMBERS) break;
    if (!KEY.test(entry.key)) continue;
    const metadata = entry.metadata === undefined || entry.metadata === "" ? "" : `;${entry.metadata}`;
    const text = `${entry.key}=${encodeURIComponent(entry.value)}${metadata}`;
    const added = bytes(text) + (out.length === 0 ? 0 : 1);
    if (size + added > MAX_BAGGAGE_BYTES) continue;
    size += added;
    out.push(text);
  }
  return out.length === 0 ? null : out.join(",");
}
