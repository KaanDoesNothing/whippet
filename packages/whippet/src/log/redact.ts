/**
 * Redaction of log fields (decision 0583): secrets, cookies and authorization headers never reach a log line,
 * whatever channel writes it. Keys are matched by name, after lower-casing and removing `-` and `_`, so
 * `Set-Cookie`, `api_key` and `accessToken` are all caught.
 */

/** Parts of a key that mark its value as secret. */
const SECRET_PARTS = [
  "password",
  "passwd",
  "secret",
  "token",
  "authorization",
  "cookie",
  "apikey",
  "privatekey",
  "creditcard",
  "cardnumber",
  "cvv",
  "otp",
] as const;

/**
 * What a redacted value is replaced with.
 *
 * @example
 * ```ts
 * ctx.log.info("signed in", { password: "hunter2" }); // written as { password: "[redacted]" }
 * ```
 */
export const REDACTED = "[redacted]";

const DEPTH = 6;

const normalize = (key: string): string => key.toLowerCase().replaceAll(/[-_\s]/g, "");

/**
 * A test for keys whose values are secret: the built-in parts, plus `extra` keys compared without case, `-` or
 * `_`.
 *
 * @example
 * ```ts
 * const secret = secretKeys(["ssn"]);
 * secret("Authorization"); // true
 * secret("SSN"); // true
 * secret("name"); // false
 * ```
 */
export function secretKeys(extra: readonly string[] = []): (key: string) => boolean {
  const exact = new Set(extra.map(normalize));
  return (key) => {
    const name = normalize(key);
    return exact.has(name) || SECRET_PARTS.some((part) => name.includes(part));
  };
}

/** Bearer and Basic credentials inside a string, such as a logged header line. */
const CREDENTIALS = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g;

/**
 * Turns an error into plain fields a log line can hold. The stack is kept, since logs are for developers and
 * operators; production responses never include it (decision 0213).
 *
 * @example
 * ```ts
 * errorFields(new TypeError("bad")); // { name: "TypeError", message: "bad", stack: "TypeError: bad\n    at ..." }
 * ```
 */
export function errorFields(error: Error): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    name: error.name,
    message: error.message.replace(CREDENTIALS, `$1 ${REDACTED}`),
  };
  if (error.stack !== undefined) fields.stack = error.stack;
  if (error.cause !== undefined)
    fields.cause =
      error.cause instanceof Error
        ? errorFields(error.cause)
        : typeof error.cause === "string"
          ? error.cause
          : JSON.stringify(error.cause);
  return fields;
}

/**
 * Copies `value` into JSON-safe data with every secret replaced by `"[redacted]"`: values under secret keys,
 * Bearer and Basic credentials inside strings, and every entry of `Headers` and `URLSearchParams` whose name is
 * secret. Errors become `{ name, message, stack }`, dates ISO strings, big integers strings; cycles and depth
 * beyond six levels are cut.
 *
 * @example
 * ```ts
 * redact({ user: "ada", password: "x", headers: { authorization: "Bearer abc" } }, secretKeys());
 * // { user: "ada", password: "[redacted]", headers: { authorization: "[redacted]" } }
 * ```
 */
export function redact(value: unknown, isSecret: (key: string) => boolean): unknown {
  const seen = new WeakSet<object>();
  const walk = (current: unknown, depth: number): unknown => {
    if (typeof current === "string") return current.replace(CREDENTIALS, `$1 ${REDACTED}`);
    if (typeof current === "bigint") return current.toString();
    if (typeof current === "function" || typeof current === "symbol") return undefined;
    if (typeof current !== "object" || current === null) return current;
    if (current instanceof Date) return Number.isNaN(current.getTime()) ? null : current.toISOString();
    if (seen.has(current)) return "[circular]";
    if (depth >= DEPTH) return "[deep]";
    seen.add(current);
    if (current instanceof Error) return walk(errorFields(current), depth + 1);
    if (current instanceof Headers || current instanceof URLSearchParams || current instanceof Map) {
      const entries: Record<string, unknown> = {};
      current.forEach((entry: unknown, key: unknown) => {
        const name = String(key);
        entries[name] = isSecret(name) ? REDACTED : walk(entry, depth + 1);
      });
      return entries;
    }
    if (Array.isArray(current)) return current.map((item) => walk(item, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(current)) {
      const copied = isSecret(key) ? REDACTED : walk(entry, depth + 1);
      if (copied !== undefined) out[key] = copied;
    }
    return out;
  };
  return walk(value, 0);
}
