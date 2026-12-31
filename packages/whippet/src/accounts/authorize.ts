/**
 * Authorization (decision 0565): gates for single abilities, policies for the actions on one kind of thing, and
 * `can` / `authorize` to check them in guards, actions, server routes and templates. Checks are synchronous, so a
 * template can call `can(ctx, "update", post)` in an `@if`; load what a rule needs before checking.
 */
import { Forbidden } from "../server/forbidden";
import { authState, scopedContext } from "./runtime";
import type { AccountUser } from "./types";

/**
 * A gate made by {@link defineGate}: pass it to `can` for typed arguments, or use its name.
 *
 * @example
 * ```ts
 * const editPost: Gate<[Post]> = defineGate("edit-post", (user, post: Post) => post.authorId === user.id);
 * ```
 */
export interface Gate<Args extends readonly unknown[]> {
  readonly kind: "gate";
  readonly name: string;
  readonly check: (user: AccountUser, ...args: Args) => boolean;
}

/**
 * The rules of a policy: one function per action, and optionally `before` (answer `true` or `false` to decide
 * for every action, such as for admins, or `undefined` to go on) and `matches` (which subjects it is for).
 *
 * @example
 * ```ts
 * const rules: PolicyRules<Post> = {
 *   matches: (value): value is Post => typeof value === "object" && value !== null && "authorId" in value,
 *   view: () => true,
 *   update: (user, post) => post.authorId === user.id,
 * };
 * ```
 */
export interface PolicyRules<Subject> {
  readonly matches?: (value: unknown) => value is Subject;
  readonly before?: (user: AccountUser, action: string) => boolean | undefined;
  readonly [action: string]:
    | ((user: AccountUser, subject: Subject) => boolean)
    | ((value: unknown) => value is Subject)
    | ((user: AccountUser, action: string) => boolean | undefined)
    | undefined;
}

/**
 * A policy made by {@link definePolicy}.
 *
 * @example
 * ```ts
 * posts.name; // "posts"
 * ```
 */
export interface Policy<Subject> {
  readonly kind: "policy";
  readonly name: string;
  readonly rules: PolicyRules<Subject>;
}

const gates = new Map<string, Gate<readonly never[]>>();
const policies = new Map<string, Policy<never>>();

/**
 * Defines a gate: one named ability and the rule that decides it. Guests are always refused, so the rule always
 * receives a user.
 *
 * @example
 * ```ts
 * import { defineGate } from "whippet-lang/accounts";
 *
 * export const editPost = defineGate("edit-post", (user, post: Post) => post.authorId === user.id);
 * ```
 */
export function defineGate<Args extends readonly unknown[]>(
  name: string,
  check: (user: AccountUser, ...args: Args) => boolean,
): Gate<Args> {
  if (!/^[\w.:-]{1,64}$/.test(name)) {
    throw new TypeError(`defineGate(name): ${JSON.stringify(name)} must be letters, digits, ".", ":", "-" or "_".`);
  }
  const gate: Gate<Args> = Object.freeze({ kind: "gate", name, check });
  // Stored without its argument types; `can` checks names, and typed calls go through the descriptor.
  gates.set(name, gate as unknown as Gate<readonly never[]>);
  return gate;
}

/**
 * Defines a policy: the actions on one kind of thing (`view`, `update`, `delete`, or any name). `can(ctx,
 * "update", post)` finds the policy whose `matches` accepts `post`; `can(ctx, "posts.update", post)` names it.
 *
 * @example
 * ```ts
 * import { definePolicy } from "whippet-lang/accounts";
 *
 * export const posts = definePolicy<Post>("posts", {
 *   matches: (value): value is Post => typeof value === "object" && value !== null && "authorId" in value,
 *   before: (user) => (user.data.role === "admin" ? true : undefined),
 *   view: () => true,
 *   update: (user, post) => post.authorId === user.id,
 *   delete: (user, post) => post.authorId === user.id,
 * });
 * ```
 */
export function definePolicy<Subject>(name: string, rules: PolicyRules<Subject>): Policy<Subject> {
  if (!/^[\w-]{1,64}$/.test(name)) {
    throw new TypeError(`definePolicy(name): ${JSON.stringify(name)} must be letters, digits, "-" or "_".`);
  }
  const policy: Policy<Subject> = Object.freeze({ kind: "policy", name, rules });
  // Stored without its subject type; `can` checks the subject with `matches` before calling a rule.
  policies.set(name, policy as unknown as Policy<never>);
  return policy;
}

/** Calls one policy rule; a missing rule refuses. */
function policyAllows(policy: Policy<never>, action: string, user: AccountUser, subject: unknown): boolean {
  const before = policy.rules.before?.(user, action);
  if (before !== undefined) return before;
  if (action === "matches" || action === "before") return false;
  const rule = policy.rules[action];
  if (typeof rule !== "function") return false;
  // An action rule takes the user and the subject; `matches` and `before` are excluded above.
  return (rule as (user: AccountUser, subject: unknown) => boolean)(user, subject);
}

function findPolicy(subject: unknown): Policy<never> | undefined {
  for (const policy of policies.values()) if (policy.rules.matches?.(subject) === true) return policy;
  return undefined;
}

type Ability = string | Gate<readonly never[]>;

const isGate = (value: unknown): value is Gate<readonly never[]> =>
  typeof value === "object" && value !== null && Reflect.get(value, "kind") === "gate";

/** Splits `(ctx, ability, ...args)` and `(ability, ...args)`; the second form reads the page's context. */
function split(
  first: unknown,
  rest: readonly unknown[],
): { ctx: object | undefined; ability: Ability; args: readonly unknown[] } {
  if (typeof first === "string" || isGate(first)) return { ctx: scopedContext(), ability: first, args: rest };
  const [ability, ...args] = rest;
  if (typeof ability !== "string" && !isGate(ability)) {
    throw new TypeError("can(ctx, ability, ...args): the ability must be a name or a gate from defineGate().");
  }
  // A context is any object the plugin attached; anything else has no user and is refused below.
  return { ctx: typeof first === "object" && first !== null ? first : undefined, ability, args };
}

function check(ctx: object | undefined, ability: Ability, args: readonly unknown[]): boolean {
  const state = authState(ctx ?? {});
  const user = state.user;
  if (user === null) return false;
  const gate = typeof ability === "string" ? gates.get(ability) : ability;
  if (gate !== undefined) {
    // A gate accepts whatever arguments its definition declared; they come from the caller.
    const rule = gate.check as (user: AccountUser, ...rest: readonly unknown[]) => boolean;
    return scoped(state.scopes, gate.name) && rule(user, ...args);
  }
  const name = ability as string; // not a gate, so a name
  const dot = name.indexOf(".");
  const subject = args[0];
  const policy = dot === -1 ? findPolicy(subject) : policies.get(name.slice(0, dot));
  if (policy === undefined) return false;
  const action = dot === -1 ? name : name.slice(dot + 1);
  if (policy.rules.matches !== undefined && subject !== undefined && !policy.rules.matches(subject)) return false;
  return scoped(state.scopes, `${policy.name}.${action}`) && policyAllows(policy, action, user, subject);
}

/**
 * Whether the request's user may do something: a gate (by descriptor or name), or a policy action
 * (`"update"` with the subject, or `"posts.update"`). Guests and unknown abilities are refused. Signed in with an
 * API token, the token needs a scope of the same name too (`"edit-post"` or `"posts.update"`). In a template,
 * leave out `ctx`: the page's context is used.
 *
 * @example
 * ```ts
 * // In a server route
 * if (!can(ctx, "update", post)) return forbidden();
 *
 * // In a template
 * @if can("update", post)
 *   a(href="/posts/{post.id}/edit") Edit
 * ```
 */
export function can<Args extends readonly unknown[]>(ctx: object, ability: Gate<Args>, ...args: Args): boolean;
export function can(ctx: object, ability: string, ...args: readonly unknown[]): boolean;
export function can<Args extends readonly unknown[]>(ability: Gate<Args>, ...args: Args): boolean;
export function can(ability: string, ...args: readonly unknown[]): boolean;
export function can(first: unknown, ...rest: readonly unknown[]): boolean {
  const { ctx, ability, args } = split(first, rest);
  return check(ctx, ability, args);
}

/** A token's scopes limit what it may do; a session may do all its user may. */
function scoped(scopes: readonly string[] | null, name: string): boolean {
  return scopes === null || scopes.includes(name) || scopes.includes("*");
}

/**
 * Like {@link can}, but throws `Forbidden` (answered with 403) when refused, so a guard, an action or a server
 * route stops there.
 *
 * @example
 * ```ts
 * export async function PATCH({ ctx, params }: ApiContext) {
 *   const post = findPost(params.id) ?? notFound();
 *   authorize(ctx, "update", post);
 *   // �
 * }
 * ```
 */
export function authorize<Args extends readonly unknown[]>(ctx: object, ability: Gate<Args>, ...args: Args): void;
export function authorize(ctx: object, ability: string, ...args: readonly unknown[]): void;
export function authorize<Args extends readonly unknown[]>(ability: Gate<Args>, ...args: Args): void;
export function authorize(ability: string, ...args: readonly unknown[]): void;
export function authorize(first: unknown, ...rest: readonly unknown[]): void {
  const { ctx, ability, args } = split(first, rest);
  if (!check(ctx, ability, args)) throw new Forbidden();
}

/**
 * Forgets every gate and policy; for tests that define their own.
 *
 * @example
 * ```ts
 * afterEach(() => resetAuthorization());
 * ```
 */
export function resetAuthorization(): void {
  gates.clear();
  policies.clear();
}
