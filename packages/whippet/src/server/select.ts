/**
 * Whether an `option` of a `select` bound to server state is the selected one (decision 0321). The compiler
 * adds `selected={$w.selected(bound, value)}` to each option, so the server renders the state's value.
 */
import { toText } from "./escape";

/**
 * True when `option` is the bound value, or one of them for a multiple `select` bound to an array. Values are
 * compared as text, the way the browser reads them back.
 *
 * @example
 * ```ts
 * selected("admin", "admin"); // true
 * selected(2, "2"); // true
 * selected(["a", "b"], "b"); // true
 * selected(null, ""); // false
 * ```
 */
export function selected(bound: unknown, option: string): boolean {
  if (Array.isArray(bound)) return bound.some((item) => toText(item) === option);
  return bound !== null && bound !== undefined && toText(bound) === option;
}
