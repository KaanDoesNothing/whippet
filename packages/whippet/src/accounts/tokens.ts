/**
 * Secrets for links, codes and cookies (decision 0562). Every token is 32 random bytes; only its SHA-256 is
 * stored. Six-digit codes are too short for a plain hash, so they are stored as an HMAC under the app's secret.
 */
import { timingSafeEqual } from "node:crypto";

/**
 * A new random token: 32 bytes as base64url, with an optional prefix such as `whp_` for API tokens.
 *
 * @example
 * ```ts
 * newToken("whp_"); // "whp_3q2-…"
 * ```
 */
export function newToken(prefix = ""): string {
  return prefix + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
}

/**
 * The SHA-256 of a token, as base64url: what stores keep and look up.
 *
 * @example
 * ```ts
 * await hashToken("abc"); // "ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0"
 * ```
 */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Buffer.from(digest).toString("base64url");
}

/**
 * Compares two strings in time that does not depend on where they differ. Different lengths answer `false`
 * after a comparison of the same cost.
 *
 * @example
 * ```ts
 * sameSecret(storedHash, await hashToken(sent));
 * ```
 */
export function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

/**
 * A six-digit code, uniformly drawn (rejection sampling, so no digit is likelier than another).
 *
 * @example
 * ```ts
 * newCode(); // "048213"
 * ```
 */
export function newCode(): string {
  const limit = 4_294_000_000; // the largest multiple of 1 000 000 below 2^32
  for (;;) {
    const [value = 0] = crypto.getRandomValues(new Uint32Array(1));
    if (value < limit) return (value % 1_000_000).toString().padStart(6, "0");
  }
}

/**
 * The keyed hash of a short secret, so a leaked store cannot be searched offline for every code.
 *
 * @example
 * ```ts
 * const key = await codeKey("a secret of at least 32 bytes ……");
 * await hashCode(key, "ada@example.com", "048213");
 * ```
 */
export async function hashCode(key: CryptoKey, email: string, code: string): Promise<string> {
  const tag = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${email}\n${code}`));
  return Buffer.from(tag).toString("base64url");
}

/**
 * The HMAC key for {@link hashCode}, derived from the app's secret for this purpose only.
 *
 * @example
 * ```ts
 * const key = await codeKey(config.secret);
 * ```
 */
export async function codeKey(secret: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(0),
      info: new TextEncoder().encode("whippet-lang/accounts code"),
    },
    material,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"],
  );
}
