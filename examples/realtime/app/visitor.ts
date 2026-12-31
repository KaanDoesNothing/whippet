/**
 * Who is chatting: each visitor gets a session on their first page view, and a short name from its id.
 */
import type { ResolvedContext } from "whippet-lang";

/**
 * Starts a session for a new visitor, so live components sign their snapshots and listen tokens for it.
 *
 * @example
 * ```ts
 * await startVisit(ctx);
 * ```
 */
export async function startVisit(ctx: ResolvedContext): Promise<void> {
  if (ctx.session.id === null) await ctx.session.set({});
}

/**
 * The visitor's display name, from their session id.
 *
 * @example
 * ```ts
 * nameOf(ctx); // "guest-3f9a"
 * ```
 */
export function nameOf(ctx: ResolvedContext): string {
  return `guest-${(ctx.session.id ?? "anon").slice(0, 4)}`;
}
