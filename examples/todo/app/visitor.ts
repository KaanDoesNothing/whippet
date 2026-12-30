/**
 * Who the todo list belongs to: the session's public id. The first page view starts an (empty) session, so
 * every visitor has their own list and live components sign their snapshots for that session.
 */
import type { ResolvedContext } from "whippet-lang";

/**
 * Starts a session for a new visitor. The todo list's `guard` calls it, so the first render already has one.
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
 * The visitor's id. The guard runs {@link startVisit} first, so a missing session is a bug.
 *
 * @example
 * ```ts
 * listTodos(visitorOf(ctx));
 * ```
 */
export function visitorOf(ctx: ResolvedContext): string {
  const id = ctx.session.id;
  if (id === null) throw new Error("The todo list needs a session; its guard starts one.");
  return id;
}
