/**
 * The error `requireRole` throws for a signed-in visitor without the role. Kept apart from `whippet-lang/auth`
 * so the Elysia plugin recognises it without loading the auth helpers.
 */

const FORBIDDEN = Symbol.for("whippet-lang.forbidden");

/**
 * Thrown when the visitor is signed in but not allowed. The Elysia plugin answers it with `403 Forbidden`.
 *
 * @example
 * ```ts
 * if (user.role !== "admin") throw new Forbidden();
 * ```
 */
export class Forbidden extends Error {
  /** Always 403. */
  readonly status = 403;
  // A registry symbol rather than `instanceof`, so two copies of this module still recognise each other.
  readonly [FORBIDDEN] = true;

  constructor(message = "Forbidden") {
    super(message);
    this.name = "Forbidden";
  }
}

/**
 * Tells whether a thrown value is a {@link Forbidden}, also across duplicate copies of `whippet-lang`.
 *
 * @example
 * ```ts
 * isForbidden(new Forbidden()); // true
 * ```
 */
export function isForbidden(value: unknown): value is Forbidden {
  return typeof value === "object" && value !== null && FORBIDDEN in value;
}

const UNAUTHORIZED = Symbol.for("whippet-lang.unauthorized");

/**
 * Thrown by `requireUser` in a server route when the request carries no session and no valid API token. The
 * plugin answers it with `401` and `WWW-Authenticate: Bearer` (decision 0567).
 *
 * @example
 * ```ts
 * if (user === null) throw new Unauthorized();
 * ```
 */
export class Unauthorized extends Error {
  /** Always 401. */
  readonly status = 401;
  readonly [UNAUTHORIZED] = true;

  constructor(message = "Unauthorized") {
    super(message);
    this.name = "Unauthorized";
  }
}

/**
 * Tells whether a thrown value is an {@link Unauthorized}, also across duplicate copies of `whippet-lang`.
 *
 * @example
 * ```ts
 * isUnauthorized(new Unauthorized()); // true
 * ```
 */
export function isUnauthorized(value: unknown): value is Unauthorized {
  return typeof value === "object" && value !== null && UNAUTHORIZED in value;
}
