/**
 * Who a snapshot belongs to, when the application gives no `identity` option (decision 0103).
 */
import type { ResolvedContext } from "./types";

/**
 * The default `identity` when sessions are on: the session's public id, or `"guest"` when signed out. A snapshot
 * made in one session then fails in any other, including the same visitor's next session after signing in.
 * The id is a hash or a random value, never the cookie itself, because snapshots are readable.
 *
 * @example
 * ```ts
 * sessionIdentity(ctx); // "kq3...Zt0" when signed in, "guest" otherwise
 * ```
 */
export function sessionIdentity(ctx: ResolvedContext): string {
  return ctx.session.id ?? "guest";
}

/**
 * The identity function the plugin uses: the application's option when given, otherwise
 * {@link sessionIdentity} when sessions are on, otherwise everyone is `"guest"`.
 *
 * @example
 * ```ts
 * const identity = identityFor(options.identity, options.session !== undefined);
 * ```
 */
export function identityFor(
  identity: ((ctx: ResolvedContext) => string) | undefined,
  sessions: boolean,
): (ctx: ResolvedContext) => string {
  return identity ?? (sessions ? sessionIdentity : () => "guest");
}
