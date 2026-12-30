/**
 * Finds the action a request names and checks its arguments (decision 0182). Only own, declared actions are
 * callable: names that reach `Object.prototype` (`constructor`, `__proto__`, `toString`, `hasOwnProperty`, ...)
 * are refused before any lookup, and the lookup itself only sees own properties.
 */
import { matches } from "./schema";
import type { LiveAction, LiveDefinition } from "./types";

const ACTION_NAME = /^[A-Za-z_$][\w$]*$/;

/**
 * Every name on `Object.prototype` (`constructor`, `__proto__`, `toString`, `hasOwnProperty`, `valueOf`, ...)
 * and `prototype`. Refused even if a definition declared one, in case its record was not null-prototype.
 */
const RESERVED = new Set<string>([...Object.getOwnPropertyNames(Object.prototype), "prototype"]);

/**
 * The declared action called `name`, or `undefined` for anything else.
 *
 * @example
 * ```ts
 * findAction(live, "add"); // the action
 * findAction(live, "constructor"); // undefined
 * ```
 */
export function findAction(definition: LiveDefinition, name: unknown): LiveAction | undefined {
  if (typeof name !== "string" || !ACTION_NAME.test(name) || RESERVED.has(name)) return undefined;
  if (!Object.hasOwn(definition.actions, name)) return undefined;
  const action = definition.actions[name];
  return typeof action?.run === "function" && Array.isArray(action.params) ? action : undefined;
}

/**
 * Whether `args` is an array with exactly one value per parameter, each matching its parameter's schema.
 *
 * @example
 * ```ts
 * checkArgs(action, [3]); // true for an action declared with (id: t.Number())
 * ```
 */
export function checkArgs(action: LiveAction, args: unknown): args is unknown[] {
  if (!Array.isArray(args) || args.length !== action.params.length) return false;
  return action.params.every((schema, index) => matches(schema, args[index]));
}
