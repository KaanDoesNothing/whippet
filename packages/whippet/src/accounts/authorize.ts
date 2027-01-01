/**
 * Authorization (decision 0565): gates for single abilities, policies for the actions on one kind of thing, and
 * `can` / `authorize` to check them in guards, actions, server routes and templates. Checks are synchronous, so a
 * template can call `can(ctx, "update", post)` in an `@if`. What a rule needs from the database comes from the
 * policy's `load`, which the plugin runs once per request before anything checks (decision 0895).
 */
import { Forbidden } from "../server/forbidden";
import { clearLoaders, loadedValue, registerLoader, runLoaders, type Loader } from "./policy-data";
import { authState, scopedContext } from "./runtime";
import type { AccountUser, MaybePromise } from "./types";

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
 * for every action, such as for admins, or `undefined` to go on), `matches` (which subjects it is for) and `load`
 * (what the rules need from the database, such as the user's roles: run once per request, before the first check,
 * and passed to every rule as its third argument). Rules are synchronous; `load` may be async.
 *
 * @example
 * ```ts
 * const rules: PolicyRules<Post, Set<number>> = {
 *   matches: (value): value is Post => typeof value === "object" && value !== null && "authorId" in value,
 *   load: async (user) => new Set(await editableBlogs(user.id)),
 *   view: () => true,
 *   update: (user, post: Post, blogs: Set<number>) => post.authorId === user.id || blogs.has(post.blogId),
 * };
 * ```
 */
export interface PolicyRules<Subject, Loaded = undefined> {
  readonly matches?: (value: unknown) => value is Subject;
  readonly load?: (user: AccountUser, ctx: object) => MaybePromise<Loaded>;
  readonly before?: (user: AccountUser, action: string, loaded: Loaded) => boolean | undefined;
  readonly [action: string]:
    | ((user: AccountUser, subject: Subject, loaded: Loaded) => boolean)
    | ((value: unknown) => value is Subject)
    | ((user: AccountUser, ctx: object) => MaybePromise<Loaded>)
    | ((user: AccountUser, action: string, loaded: Loaded) => boolean | undefined)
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
export interface Policy<Subject, Loaded = undefined> {
  readonly kind: "policy";
  readonly name: string;
  readonly rules: PolicyRules<Subject, Loaded>;
}

/** A policy as the registry keeps it: without its subject and load types. */
type StoredPolicy = Policy<never, unknown>;

const gates = new Map<string, Gate<readonly never[]>>();
const policies = new Map<string, StoredPolicy>();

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
 * With `load`, the plugin runs it once per request of a signed-in user, before the page, action or route, and
 * every rule receives its result; policies that share one `load` function share one call.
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
 *
 * // Roles in a table: loaded once per request, read by every rule.
 * export const projects = definePolicy<Project, Roles>("projects", {
 *   matches: isProject,
 *   load: (user) => rolesOf(user.id),
 *   view: (user, project: Project, roles: Roles) => roles.has(project.teamId),
 * });
 * ```
 */
export function definePolicy<Subject, Loaded = undefined>(
  name: string,
  rules: PolicyRules<Subject, Loaded>,
): Policy<Subject, Loaded> {
  if (!/^[\w-]{1,64}$/.test(name)) {
    throw new TypeError(`definePolicy(name): ${JSON.stringify(name)} must be letters, digits, "-" or "_".`);
  }
  if (rules.load !== undefined && typeof rules.load !== "function") {
    throw new TypeError(`definePolicy("${name}", { load }): load must be a function of the user and the context.`);
  }
  const policy: Policy<Subject, Loaded> = Object.freeze({ kind: "policy", name, rules });
  // Stored without its subject and load types; `can` checks the subject with `matches` before calling a rule.
  policies.set(name, policy as unknown as StoredPolicy);
  registerLoader(name, rules.load);
  return policy;
}

/** The answer of a rule: only `true` allows. A promise means an async rule, which must never allow by being truthy. */
function answer(result: unknown, what: string): boolean {
  if (typeof result === "object" && result !== null && typeof Reflect.get(result, "then") === "function") {
    throw new TypeError(
      `${what} returned a promise. Rules are synchronous so templates can check them: read what they need in the policy's load.`,
    );
  }
  return result === true;
}

/** What the policy's load answered for this request; it must have run. */
function loadedFor(policy: StoredPolicy, ctx: object | undefined, user: AccountUser): unknown {
  const load: Loader | undefined = policy.rules.load;
  if (load === undefined) return undefined;
  const loaded = ctx === undefined ? { found: false, value: undefined } : loadedValue(ctx, user, load);
  if (!loaded.found) {
    throw new Error(
      `The "${policy.name}" policy's load has not run for this request. Define policies in a module whippet.config.ts imports, so they exist before the first request; outside a request, call await loadPolicies(ctx) first.`,
    );
  }
  return loaded.value;
}

/** Calls one policy rule; a missing rule refuses. */
function policyAllows(policy: StoredPolicy, action: string, user: AccountUser, subject: unknown, loaded: unknown) {
  const before = policy.rules.before?.(user, action, loaded);
  if (before !== undefined) return answer(before, `The "${policy.name}" policy's before`);
  if (action === "matches" || action === "before" || action === "load") return false;
  const rule = policy.rules[action];
  if (typeof rule !== "function") return false;
  // An action rule takes the user, the subject and what the policy loaded; the other keys are excluded above.
  const result = (rule as (user: AccountUser, subject: unknown, loaded: unknown) => unknown)(user, subject, loaded);
  return answer(result, `The "${policy.name}.${action}" rule`);
}

function findPolicy(subject: unknown): StoredPolicy | undefined {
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
    const rule = gate.check as (user: AccountUser, ...rest: readonly unknown[]) => unknown;
    return scoped(state.scopes, gate.name) && answer(rule(user, ...args), `The "${gate.name}" gate`);
  }
  const name = ability as string; // not a gate, so a name
  const dot = name.indexOf(".");
  const subject = args[0];
  const policy = dot === -1 ? findPolicy(subject) : policies.get(name.slice(0, dot));
  if (policy === undefined) return false;
  const action = dot === -1 ? name : name.slice(dot + 1);
  if (policy.rules.matches !== undefined && subject !== undefined && !policy.rules.matches(subject)) return false;
  if (!scoped(state.scopes, `${policy.name}.${action}`)) return false;
  return policyAllows(policy, action, user, subject, loadedFor(policy, ctx, user));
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

/** The first argument of a gate, which `authorize` answers. */
type FirstOf<Args extends readonly unknown[]> = Args extends readonly [infer First, ...unknown[]] ? First : undefined;

/**
 * Like {@link can}, but throws `Forbidden` (answered with 403) when refused, so a guard, an action or a server
 * route stops there. Answers its subject (the first argument after the ability), so a `@route` load checks and
 * keeps the record in one line.
 *
 * @example
 * ```ts
 * export async function PATCH({ ctx, params }: ApiContext) {
 *   const post = authorize(ctx, "update", (await findPost(params.id)) ?? notFound());
 *   // post is the record, and the user may update it
 * }
 * ```
 */
export function authorize<Args extends readonly unknown[]>(
  ctx: object,
  ability: Gate<Args>,
  ...args: Args
): FirstOf<Args>;
export function authorize<T>(ctx: object, ability: string, subject: T, ...rest: readonly unknown[]): T;
export function authorize(ctx: object, ability: string): undefined;
export function authorize<Args extends readonly unknown[]>(ability: Gate<Args>, ...args: Args): FirstOf<Args>;
export function authorize<T>(ability: string, subject: T, ...rest: readonly unknown[]): T;
export function authorize(ability: string): undefined;
export function authorize(first: unknown, ...rest: readonly unknown[]): unknown {
  const { ctx, ability, args } = split(first, rest);
  if (!check(ctx, ability, args)) throw new Forbidden();
  return args[0];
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
  clearLoaders();
}

/**
 * Runs every policy's `load` again for the request's user. The plugin runs them once per request, before the page,
 * action or route; call this when the same request changed what they load (a new role) and checks again, or for a
 * context the plugin did not prepare. Guests load nothing.
 *
 * @example
 * ```ts
 * await db.members.insert({ teamId: team.id, userId: user.id, role: "owner" });
 * await loadPolicies(ctx);
 * authorize(ctx, "teams.manage", team);
 * ```
 */
export async function loadPolicies(ctx: object): Promise<void> {
  const user = authState(ctx).user;
  if (user !== null) await runLoaders(ctx, user, true);
}

/**
 * What a policy's `load` answered for this request, such as the roles its rules read: for a blueprint's `scope`
 * or a template that shows them. `undefined` for guests and for a policy without `load`.
 *
 * @example
 * ```ts
 * scope: (ctx) => ({ teamId: [...(policyData(ctx, issues)?.keys() ?? [])] }),
 * ```
 */
export function policyData<Subject, Loaded>(ctx: object, policy: Policy<Subject, Loaded>): Loaded | undefined {
  const user = authState(ctx).user;
  if (user === null || policy.rules.load === undefined) return undefined;
  // The value this policy's own `load` answered, kept untyped next to the others.
  return loadedFor(policy as unknown as StoredPolicy, ctx, user) as Loaded;
}
