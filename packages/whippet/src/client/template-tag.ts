/**
 * The checks of `{expr}(attrs)` tags (decision 0673) for client-rendered blocks: a piece of the block helpers of
 * its own (decision 0682), which a client module imports from `whippet:template-tag` only when one of its blocks
 * has such a tag, so other pages never download it.
 *
 * @example
 * ```ts
 * import * as $wt from "whippet:template-tag";
 * const name = $wt.tag(as); // "a"
 * ```
 */
export { isVoid, tag } from "../server/tag";
