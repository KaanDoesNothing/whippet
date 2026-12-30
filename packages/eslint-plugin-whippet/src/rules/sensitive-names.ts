/**
 * Which names look like secrets, for `no-sensitive-state`.
 */
import { words } from "./utils";

const SENSITIVE_WORDS = new Set([
  "password",
  "passwd",
  "passphrase",
  "pwd",
  "secret",
  "secrets",
  "token",
  "tokens",
  "credential",
  "credentials",
  "apikey",
  "otp",
  "ssn",
]);

const SENSITIVE_PAIRS: readonly (readonly [string, string])[] = [
  ["api", "key"],
  ["private", "key"],
  ["secret", "key"],
  ["access", "key"],
  ["session", "id"],
];

/**
 * True for names such as `password`, `resetToken`, `API_KEY` or `clientSecret`.
 *
 * @example
 * ```ts
 * isSensitiveName("resetToken"); // true
 * isSensitiveName("sessionId"); // true
 * isSensitiveName("title"); // false
 * ```
 */
export function isSensitiveName(name: string): boolean {
  const parts = words(name);
  if (parts.some((word) => SENSITIVE_WORDS.has(word))) return true;
  return SENSITIVE_PAIRS.some(([a, b]) => parts.some((word, i) => word === a && parts[i + 1] === b));
}
