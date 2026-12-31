/**
 * Reading the signed-in user (decision 0567): `currentUser(ctx)` and `requireUser(ctx)`, for pages, actions,
 * guards and server routes alike. A server route also accepts a personal API token in `Authorization: Bearer`.
 */
import { redirect } from "../index";
import { Forbidden, Unauthorized } from "../server/forbidden";
import { authState, scopedContext } from "./runtime";
import type { AccountUser } from "./types";

/**
 * The signed-in user of the request, or `null`. Synchronous: the plugin loaded the user before the page or route
 * ran. In a template, leave out `ctx`: the page's context is used.
 *
 * @example
 * ```ts
 * @route
 *   load user = currentUser(ctx)
 * ```
 */
export function currentUser(ctx?: object): AccountUser | null {
  return authState(ctx ?? scopedContext() ?? {}).user;
}

/**
 * Options of {@link requireUser}.
 *
 * @example
 * ```ts
 * const options: RequireUserOptions = { scope: "posts:write", verified: true };
 * ```
 */
export interface RequireUserOptions {
  /** A scope an API token must have; sessions may do everything their user may. */
  readonly scope?: string;
  /** Require a confirmed email address; others get `Forbidden`. */
  readonly verified?: boolean;
}

/**
 * The signed-in user, or stops the request: a page or form sends the visitor to the sign-in page, a server route
 * under `/api` answers 401 with `WWW-Authenticate: Bearer`. A token without `scope`, or a user without a
 * confirmed address when `verified` is set, gets 403.
 *
 * @example
 * ```ts
 * // app/api/posts.ts
 * export async function POST({ ctx, body }: ApiContext) {
 *   const user = requireUser(ctx, { scope: "posts:write" });
 *   return createPost(user.id, body);
 * }
 * ```
 */
export function requireUser(
  ctx: object & { readonly session?: { readonly loginPath: string } },
  options: RequireUserOptions = {},
): AccountUser {
  const state = authState(ctx);
  const user = state.user;
  if (user === null) {
    if (state.api) throw new Unauthorized();
    throw redirect(ctx.session?.loginPath ?? "/login");
  }
  if (options.scope !== undefined && state.scopes !== null && !state.scopes.includes(options.scope)) {
    throw new Forbidden();
  }
  if (options.verified === true && user.emailVerifiedAt === null) throw new Forbidden();
  return user;
}
