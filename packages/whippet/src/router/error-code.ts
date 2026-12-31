/**
 * The error code the plugin decides by (decision 0840). Elysia takes a thrown value's own `code` property as its
 * error code, so a `DOMException` (numeric `code`), a Node-style error (`"ECONNREFUSED"`) or a `SQLiteError`
 * (`"SQLITE_ERROR"`) would otherwise not look like a server error at all.
 */
import { ElysiaCustomStatusResponse } from "elysia";

/** The string codes Elysia gives its own errors. Any other code is the thrown value's own, not Elysia's. */
const ELYSIA_CODES: ReadonlySet<unknown> = new Set([
  "NOT_FOUND",
  "VALIDATION",
  "PARSE",
  "INVALID_COOKIE_SIGNATURE",
  "INVALID_FILE_TYPE",
  "INTERNAL_SERVER_ERROR",
  "UNKNOWN",
]);

/**
 * Elysia's error code when it is one of Elysia's own, or the status of a thrown `status(...)`; for anything else
 * `"UNKNOWN"`, which is a server error.
 *
 * @example
 * ```ts
 * app.onError(({ error, code }) => (isServerFault(errorCode(error, code)) ? logAndAnswer(error) : undefined));
 * ```
 */
export function errorCode(error: unknown, code: unknown): unknown {
  // `status(418)` thrown by the app: Elysia answers it with that status, which is no fault of the server.
  if (error instanceof ElysiaCustomStatusResponse) return code;
  return ELYSIA_CODES.has(code) ? code : "UNKNOWN";
}

/**
 * Whether an error code from {@link errorCode} is the server's fault. Validation, parse and not-found errors keep
 * Elysia's own answer.
 *
 * @example
 * ```ts
 * if (!isServerFault(errorCode(error, code))) return;
 * ```
 */
export function isServerFault(code: unknown): boolean {
  return code === "UNKNOWN" || code === "INTERNAL_SERVER_ERROR";
}
