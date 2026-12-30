/**
 * The ESLint parser object for `.whip` files: `{ meta, parseForESLint }`.
 */
import { parseForESLint } from "./parse";

export type { WhipParseResult, WhipParserServices } from "./parse";
export type * from "./nodes";
export type { EsNode, Location, Point } from "./es-node";
export { WHIP_VISITOR_KEYS } from "./nodes";

/**
 * The parser, for `languageOptions.parser`. `configs.recommended` sets it for `**\/*.whip` already.
 *
 * @example
 * ```ts
 * import { parser } from "eslint-plugin-whippet";
 *
 * export default [{ files: ["**\/*.whip"], languageOptions: { parser } }];
 * ```
 */
export const parser = {
  meta: { name: "eslint-plugin-whippet/parser", version: "0.0.0" },
  parseForESLint,
};
