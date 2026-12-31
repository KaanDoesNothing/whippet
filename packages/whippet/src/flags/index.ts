/**
 * `whippet-lang/flags` (decisions 0547 to 0549): feature flags from the `flags` config option, decided per request
 * as `ctx.flags`, with stable percentage rollouts and overrides stored in the storage layer.
 *
 * @example
 * ```ts
 * import { setFlag } from "whippet-lang/flags";
 *
 * await setFlag("newCheckout", true); // on for everyone until cleared with null
 * ```
 */
export {
  bucket,
  checkFlags,
  decideFlag,
  defineFlags,
  rolesOf,
  type FlagDefinition,
  type FlagOverride,
  type FlagRule,
  type FlagsOf,
  type FlagsOption,
} from "./define";
export { currentFlags, publicFlags, setFlag, type FlagState } from "./store";
