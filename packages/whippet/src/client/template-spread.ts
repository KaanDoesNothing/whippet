/**
 * How client-rendered blocks join runtime attributes a spread brings (decision 0671): a piece of the block helpers
 * of its own (decision 0682), which a client module imports from `whippet:template-spread` only when one of its
 * blocks has an element with a spread, and passes to `attrs`.
 *
 * @example
 * ```ts
 * import { joinRuntime as $wj } from "whippet:template-spread";
 * const html = $w.attrs([spread(rest)], $wj);
 * ```
 */
export { joinRuntime } from "../server/forward";
