/**
 * The encrypted cookie format of the default session store (decision 0101).
 *
 * A value is `v1.` and the base64url of a 12-byte random IV followed by the AES-256-GCM ciphertext and tag of
 * `{"i": id, "d": data, "e": expiresAt}`. GCM authenticates as well as encrypts, so a changed byte fails to open.
 * The version prefix lets a later format be read next to this one.
 */
import type { Session } from "../index";
import type { Keyring } from "../server/keys";

const PREFIX = "v1.";
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Binds ciphertexts to this use, on top of the per-purpose HKDF key. */
const AAD = new TextEncoder().encode("whippet-lang session cookie v1");

/**
 * Browsers keep at most 4096 bytes of a cookie's name and value. Larger cookies are dropped without an error,
 * which would sign the visitor out silently, so `seal` refuses them instead.
 */
export const MAX_COOKIE_BYTES = 4096;

/**
 * The contents of a session cookie once opened.
 *
 * @example
 * ```ts
 * const payload: CookiePayload = { id: "Qm9i...", data: { userId: 1 }, expiresAt: Date.now() + 3_600_000 };
 * ```
 */
export interface CookiePayload {
  readonly id: string;
  readonly data: Session;
  readonly expiresAt: number;
}

/**
 * Encrypts `payload` with the primary key. Throws when the cookie `name=value` would exceed
 * {@link MAX_COOKIE_BYTES}, naming the size and the fix.
 *
 * @example
 * ```ts
 * const value = await seal(keys, "whippet_session", { id, data: { userId: 1 }, expiresAt });
 * ```
 */
export async function seal(keys: Keyring, name: string, payload: CookiePayload): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plain = new TextEncoder().encode(JSON.stringify({ i: payload.id, d: payload.data, e: payload.expiresAt }));
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD }, keys.primary, plain);
  const value = PREFIX + Buffer.concat([iv, new Uint8Array(sealed)]).toString("base64url");
  const size = name.length + 1 + value.length;
  if (size > MAX_COOKIE_BYTES) {
    throw new Error(
      `session.set(): the session cookie would be ${size.toString()} bytes, over the browser limit of ` +
        `${MAX_COOKIE_BYTES.toString()}. Keep only ids in the session (load the rest per request), or use ` +
        `a server store such as sqliteSessionStore(db).`,
    );
  }
  return value;
}

/**
 * The opened payload, and whether it was encrypted with a key other than the primary one (so it should be
 * sealed again with the primary key, which lets old keys be retired).
 *
 * @example
 * ```ts
 * const opened: Opened = { payload, rotated: false };
 * ```
 */
export interface Opened {
  readonly payload: CookiePayload;
  readonly rotated: boolean;
}

/**
 * Decrypts a cookie value with each key in turn. Returns `null` for anything that is not a valid, untampered
 * value from one of the keys; expiry is the caller's check.
 *
 * @example
 * ```ts
 * const opened = await open(keys, cookieValue);
 * if (opened && opened.payload.expiresAt > Date.now()) use(opened.payload.data);
 * ```
 */
export async function open(keys: Keyring, value: string): Promise<Opened | null> {
  // `seal` never writes more than this, so a longer value is forged; refusing it first bounds the work per request.
  if (value.length > MAX_COOKIE_BYTES) return null;
  if (!value.startsWith(PREFIX) || !/^[\w-]+$/.test(value.slice(PREFIX.length))) return null;
  const bytes = new Uint8Array(Buffer.from(value.slice(PREFIX.length), "base64url"));
  if (bytes.byteLength < IV_BYTES + TAG_BYTES) return null;
  const iv = bytes.subarray(0, IV_BYTES);
  const sealed = bytes.subarray(IV_BYTES);
  for (const [index, key] of keys.all.entries()) {
    let plain: ArrayBuffer;
    try {
      plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: AAD }, key, sealed);
    } catch {
      continue; // Wrong key or tampered value: GCM's tag check failed.
    }
    const payload = parsePayload(new TextDecoder().decode(plain));
    return payload && { payload, rotated: index > 0 };
  }
  return null;
}

function parsePayload(json: string): CookiePayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const { i, d, e } = parsed as Record<string, unknown>; // An object was checked above; fields are checked next.
  if (typeof i !== "string" || typeof e !== "number" || typeof d !== "object" || d === null) return null;
  // Only Whippet can produce a value that decrypts, and it sealed a Session; the shape was checked above.
  const sealed: unknown = d;
  return { id: i, data: sealed as Session, expiresAt: e };
}
