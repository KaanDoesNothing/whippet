/**
 * What policies load for a request (decision 0895): each policy's `load(user, ctx)` runs once per request, after the
 * plugin knows the user and before the page, action or route runs, so rules stay synchronous and templates keep
 * calling `can()`. Results are kept per context and per load function: policies that share one function share
 * one call. Without a policy that loads, nothing here runs.
 */
import type { AccountUser } from "./types";

/** A policy's `load`, as stored: its result type belongs to the policy that declared it. */
export type Loader = (user: AccountUser, ctx: object) => unknown;

interface Loaded {
  readonly user: AccountUser;
  readonly values: Map<Loader, unknown>;
}

/** The `load` of each policy that has one, by policy name. */
const loaders = new Map<string, Loader>();
const results = new WeakMap<object, Loaded>();

/**
 * Records (or, with `undefined`, forgets) the load of the policy `name`.
 *
 * @example
 * ```ts
 * registerLoader("issues", async (user) => rolesOf(user.id));
 * ```
 */
export function registerLoader(name: string, load: Loader | undefined): void {
  if (load === undefined) loaders.delete(name);
  else loaders.set(name, load);
}

/**
 * Forgets every load; with the gates and policies, for tests.
 *
 * @example
 * ```ts
 * clearLoaders();
 * ```
 */
export function clearLoaders(): void {
  loaders.clear();
}

/**
 * Runs every policy's load for `user` on `ctx`, unless it already ran for this user (`again` runs it anyway).
 * Answers `undefined` without a policy that loads, so a request without one pays no await.
 *
 * @example
 * ```ts
 * const pending = runLoaders(ctx, user);
 * if (pending !== undefined) await pending;
 * ```
 */
export function runLoaders(ctx: object, user: AccountUser, again = false): Promise<void> | undefined {
  if (loaders.size === 0) return undefined;
  if (!again && results.get(ctx)?.user === user) return undefined;
  return (async () => {
    const unique = [...new Set(loaders.values())];
    const values = await Promise.all(unique.map((load) => load(user, ctx)));
    results.set(ctx, { user, values: new Map(unique.map((load, index) => [load, values[index]])) });
  })();
}

/**
 * What `load` answered for `user` on `ctx`; `found` is `false` when it has not run for this user.
 *
 * @example
 * ```ts
 * const { found, value } = loadedValue(ctx, user, policy.rules.load);
 * ```
 */
export function loadedValue(ctx: object, user: AccountUser, load: Loader): { found: boolean; value: unknown } {
  const entry = results.get(ctx);
  if (entry?.user !== user || !entry.values.has(load)) return { found: false, value: undefined };
  return { found: true, value: entry.values.get(load) };
}
