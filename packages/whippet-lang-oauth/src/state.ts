/**
 * The short-lived sign-in cookie (decision 0241): it carries `state`, the PKCE verifier, the OIDC nonce and where
 * to go afterwards from the start of a sign-in to its callback, encrypted and bound to the browser that started it.
 *
 * The key is derived from the app's `secret` with HKDF under its own label, so it never decrypts a session cookie
 * and no session key ever decrypts it.
 */

const PREFIX = "v1.";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MIN_SECRET_BYTES = 32;
const SALT = new TextEncoder().encode("whippet-lang-oauth/keys");
const INFO = new TextEncoder().encode("whippet-lang-oauth state v1");
/** Binds ciphertexts to this use, on top of the separate key. */
const AAD = new TextEncoder().encode("whippet-lang-oauth state cookie v1");

/**
 * What the sign-in cookie holds between the start and the callback.
 *
 * @example
 * ```ts
 * const pending: PendingSignIn = { provider: "github", state, verifier, nonce, returnTo: "/", expiresAt };
 * ```
 */
export interface PendingSignIn {
  readonly provider: string;
  readonly state: string;
  readonly verifier: string;
  readonly nonce: string;
  readonly returnTo: string;
  readonly expiresAt: number;
}

/** AES-256-GCM keys, primary first: the primary encrypts, every key decrypts (key rotation, as in whippet-lang). */
export type StateKeys = readonly [CryptoKey, ...CryptoKey[]];

/**
 * Checks the `secret` option and returns it as a list, primary first. Every key must have at least 32 bytes, as
 * `whippet({ secret })` requires, so the server does not start with a weak key.
 *
 * @example
 * ```ts
 * checkSecret([newKey, oldKey]); // [newKey, oldKey]
 * ```
 */
export function checkSecret(secret: string | readonly string[]): readonly [string, ...string[]] {
  const [first, ...rest]: readonly unknown[] = typeof secret === "string" ? [secret] : secret;
  if (first === undefined) throw new Error("oauth({ secret }): give at least one key.");
  const check = (key: unknown, index: number): string => {
    if (typeof key !== "string" || new TextEncoder().encode(key).byteLength < MIN_SECRET_BYTES) {
      throw new Error(
        `oauth({ secret }): key ${index.toString()} must be a string of at least ${MIN_SECRET_BYTES.toString()} bytes; ` +
          "pass the same secret as whippet({ secret }).",
      );
    }
    return key;
  };
  return [check(first, 0), ...rest.map((key, index) => check(key, index + 1))];
}

async function deriveKey(secret: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: SALT, info: INFO },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * Derives the sign-in cookie keys from the secrets {@link checkSecret} returned.
 *
 * @example
 * ```ts
 * const keys = await stateKeys(checkSecret(Bun.env.WHIPPET_SECRET ?? ""));
 * ```
 */
export async function stateKeys(secrets: readonly [string, ...string[]]): Promise<StateKeys> {
  const [first, ...rest] = secrets;
  return [await deriveKey(first), ...(await Promise.all(rest.map(deriveKey)))];
}

/**
 * `bytes` random bytes as base64url.
 *
 * @example
 * ```ts
 * const state = randomToken(32); // 43 characters
 * ```
 */
export function randomToken(bytes: number): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("base64url");
}

/**
 * The PKCE S256 challenge of a verifier (RFC 7636 section 4.2): base64url of its SHA-256.
 *
 * @example
 * ```ts
 * await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"); // "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
 * ```
 */
export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return Buffer.from(digest).toString("base64url");
}

/**
 * Encrypts the pending sign-in with the primary key.
 *
 * @example
 * ```ts
 * cookie.value = await sealPending(keys, pending);
 * ```
 */
export async function sealPending(keys: StateKeys, pending: PendingSignIn): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plain = new TextEncoder().encode(JSON.stringify(pending));
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD }, keys[0], plain);
  return PREFIX + Buffer.concat([iv, new Uint8Array(sealed)]).toString("base64url");
}

/**
 * Decrypts a sign-in cookie. Returns `null` for anything that is not an untampered value made by one of the keys,
 * or that has expired at `now`.
 *
 * @example
 * ```ts
 * const pending = await openPending(keys, cookieValue, Date.now());
 * ```
 */
export async function openPending(keys: StateKeys, value: string, now: number): Promise<PendingSignIn | null> {
  if (!value.startsWith(PREFIX) || !/^[\w-]+$/.test(value.slice(PREFIX.length))) return null;
  const bytes = new Uint8Array(Buffer.from(value.slice(PREFIX.length), "base64url"));
  if (bytes.byteLength < IV_BYTES + TAG_BYTES) return null;
  const iv = bytes.subarray(0, IV_BYTES);
  for (const key of keys) {
    let plain: ArrayBuffer;
    try {
      plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: AAD }, key, bytes.subarray(IV_BYTES));
    } catch {
      continue; // Wrong key or a changed byte: GCM's tag check failed.
    }
    const pending = parsePending(new TextDecoder().decode(plain));
    return pending && pending.expiresAt > now ? pending : null;
  }
  return null;
}

function parsePending(json: string): PendingSignIn | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  // An object was checked above; each field is checked next.
  const { provider, state, verifier, nonce, returnTo, expiresAt } = parsed as Record<string, unknown>;
  if (
    typeof provider !== "string" ||
    typeof state !== "string" ||
    typeof verifier !== "string" ||
    typeof nonce !== "string" ||
    typeof returnTo !== "string" ||
    typeof expiresAt !== "number"
  ) {
    return null;
  }
  return { provider, state, verifier, nonce, returnTo, expiresAt };
}
