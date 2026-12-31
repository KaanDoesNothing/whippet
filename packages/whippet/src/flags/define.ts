/**
 * Feature flag definitions and how a flag is decided for one request (decisions 0547 and 0548). Flags are on or off.
 * In order, the first rule that applies decides: an override for this identity, an override for everyone, `deny`,
 * `allow`, the rollout percentage, then `default`. The rollout puts each identity in a stable bucket from 0 to 99.99
 * (a SHA-256 hash of the flag name and the identity), so the same visitor keeps the same answer, and raising the
 * percentage only adds visitors.
 */
import { createHash } from "node:crypto";
import type { ResolvedContext } from "../session/types";

/**
 * Who a rule matches: an identity or a role as a string, or a function of the request's context.
 *
 * @example
 * ```ts
 * const rules: readonly FlagRule[] = ["admin", "user-42", (ctx) => ctx.user?.beta === true];
 * ```
 */
export type FlagRule = string | ((ctx: ResolvedContext) => boolean);

/**
 * One flag of the `flags` config option.
 *
 * @example
 * ```ts
 * const newCheckout: FlagDefinition = { default: false, rollout: { percent: 20 }, allow: ["admin"] };
 * ```
 */
export interface FlagDefinition {
  /** The value when no other rule applies. Defaults to `false`. */
  readonly default?: boolean;
  /** Turns the flag on for this share of identities, from 0 to 100. */
  readonly rollout?: { readonly percent: number };
  /** On for these identities or roles, whatever the rollout says. */
  readonly allow?: readonly FlagRule[];
  /** Off for these identities or roles; wins over `allow`. */
  readonly deny?: readonly FlagRule[];
  /** Lets the value reach the browser through `publicFlags(ctx)` and JSON. Off by default. */
  readonly public?: boolean;
  /** Shown in the DevTools and `whippet flags list`. */
  readonly description?: string;
}

/**
 * The `flags` config option: flag definitions by name.
 *
 * @example
 * ```ts
 * const flags: FlagsOption = { newCheckout: { default: false, rollout: { percent: 20 }, allow: ["admin"] } };
 * ```
 */
export type FlagsOption = Readonly<Record<string, FlagDefinition>>;

/**
 * Stored overrides of one flag: for everyone (`value`) and per identity.
 *
 * @example
 * ```ts
 * const override: FlagOverride = { value: null, identities: { "user-42": true } };
 * ```
 */
export interface FlagOverride {
  readonly value: boolean | null;
  readonly identities: Readonly<Record<string, boolean>>;
}

const NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

function checkRules(name: string, key: "allow" | "deny", rules: unknown): void {
  if (rules === undefined) return;
  if (!Array.isArray(rules) || !rules.every((rule) => typeof rule === "string" || typeof rule === "function")) {
    throw new TypeError(
      `whippet: flags.${name}.${key}: use a list of identities, roles or functions. Example: ["admin"].`,
    );
  }
}

/**
 * Checks the `flags` option at startup and returns it; a bad entry throws `whippet: flags.<name>...`.
 *
 * @example
 * ```ts
 * checkFlags({ newCheckout: { default: false, rollout: { percent: 20 } } });
 * ```
 */
export function checkFlags(flags: FlagsOption): FlagsOption {
  for (const [name, definition] of Object.entries(flags)) {
    if (!NAME.test(name)) {
      throw new TypeError(
        `whippet: flags: "${name}" is not a flag name. Use letters, digits and _, such as newCheckout.`,
      );
    }
    if (typeof definition !== "object" || Array.isArray(definition)) {
      throw new TypeError(`whippet: flags.${name}: use an object such as { default: false }.`);
    }
    if (definition.default !== undefined && typeof definition.default !== "boolean") {
      throw new TypeError(`whippet: flags.${name}.default: use true or false.`);
    }
    const percent = definition.rollout?.percent;
    if (definition.rollout !== undefined && (typeof percent !== "number" || !(percent >= 0 && percent <= 100))) {
      throw new TypeError(`whippet: flags.${name}.rollout.percent: use a number from 0 to 100.`);
    }
    checkRules(name, "allow", definition.allow);
    checkRules(name, "deny", definition.deny);
  }
  return flags;
}

/**
 * The stable bucket of an identity for a flag, from 0 (inclusive) to 100 (exclusive), in steps of 0.01.
 *
 * @example
 * ```ts
 * bucket("newCheckout", "user-42"); // 37.21, the same on every call and every server
 * ```
 */
export function bucket(flag: string, identity: string): number {
  const digest = createHash("sha256").update(`${flag}\0${identity}`).digest();
  return (digest.readUInt32BE(0) % 10_000) / 100;
}

/**
 * The roles of a request's context: `ctx.roles`, `ctx.role`, `ctx.user.roles` or `ctx.user.role`, whichever are
 * strings or lists of strings.
 *
 * @example
 * ```ts
 * rolesOf({ user: { role: "admin" } }); // ["admin"]
 * ```
 */
export function rolesOf(ctx: unknown): string[] {
  const roles: string[] = [];
  const add = (value: unknown): void => {
    if (typeof value === "string") roles.push(value);
    else if (Array.isArray(value)) for (const item of value) if (typeof item === "string") roles.push(item);
  };
  if (typeof ctx !== "object" || ctx === null) return roles;
  add(Reflect.get(ctx, "roles"));
  add(Reflect.get(ctx, "role"));
  const user: unknown = Reflect.get(ctx, "user");
  if (typeof user === "object" && user !== null) {
    add(Reflect.get(user, "roles"));
    add(Reflect.get(user, "role"));
  }
  return roles;
}

function matches(
  rules: readonly FlagRule[] | undefined,
  identity: string,
  roles: () => readonly string[],
  ctx: ResolvedContext,
): boolean {
  if (rules === undefined) return false;
  return rules.some((rule) => (typeof rule === "function" ? rule(ctx) : rule === identity || roles().includes(rule)));
}

/**
 * Decides one flag for one request.
 *
 * @example
 * ```ts
 * decideFlag("newCheckout", { rollout: { percent: 20 } }, null, { identity: "user-42", ctx }); // true or false
 * ```
 */
export function decideFlag(
  name: string,
  definition: FlagDefinition,
  override: FlagOverride | null,
  request: { readonly identity: string; readonly ctx: ResolvedContext },
): boolean {
  const own = override?.identities[request.identity];
  if (own !== undefined) return own;
  if (override !== null && override.value !== null) return override.value;
  let roles: readonly string[] | null = null;
  const lazyRoles = (): readonly string[] => (roles ??= rolesOf(request.ctx));
  if (matches(definition.deny, request.identity, lazyRoles, request.ctx)) return false;
  if (matches(definition.allow, request.identity, lazyRoles, request.ctx)) return true;
  if (definition.rollout !== undefined && bucket(name, request.identity) < definition.rollout.percent) return true;
  return definition.default ?? false;
}

/**
 * The `ctx.flags` type of a set of definitions, for augmenting `Flags`.
 *
 * @example
 * ```ts
 * declare module "whippet-lang" {
 *   interface Flags extends FlagsOf<typeof flags> {}
 * }
 * ```
 */
export type FlagsOf<T extends FlagsOption> = { readonly [K in keyof T]: boolean };

/**
 * Types flag definitions kept in their own file, so `FlagsOf<typeof flags>` knows their names. Returns its
 * argument unchanged.
 *
 * @example
 * ```ts
 * // app/flags.ts
 * import { defineFlags } from "whippet-lang/flags";
 *
 * export const flags = defineFlags({ newCheckout: { default: false, rollout: { percent: 20 }, allow: ["admin"] } });
 * ```
 */
export function defineFlags<const T extends FlagsOption>(flags: T): T {
  return flags;
}
