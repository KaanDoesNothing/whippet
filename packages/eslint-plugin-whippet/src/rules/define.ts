/**
 * A typed way to write rules that visit template nodes. ESLint's own listener type only knows ESTree node
 * types, so `defineRule` widens a template listener to it in one place.
 */
import type { Rule } from "eslint";
import type { WhipNodes } from "../parser/nodes";

/**
 * The level a rule has in `configs.recommended`.
 *
 * @example
 * ```ts
 * const level: RecommendedLevel = "warn";
 * ```
 */
export type RecommendedLevel = "error" | "warn" | "off";

/**
 * Rule metadata with the recommended level as `docs.recommended`, which the docs read to build rule tables.
 *
 * @example
 * ```ts
 * const meta: WhipRuleMeta = {
 *   type: "problem",
 *   docs: { description: "Requires a guard on actions.", recommended: "error" },
 *   schema: [],
 * };
 * ```
 */
export interface WhipRuleMeta extends Rule.RuleMetaData {
  readonly docs: {
    readonly description: string;
    readonly recommended: RecommendedLevel;
  };
}

/**
 * Visitors for template nodes, plus `Program:exit` for rules that report at the end.
 *
 * @example
 * ```ts
 * const listener: WhipListener = {
 *   WhipRawHtml: (node) => console.log(node.expression),
 *   "Program:exit": () => console.log("done"),
 * };
 * ```
 */
export type WhipListener = { [K in keyof WhipNodes]?: (node: WhipNodes[K]) => void } & {
  "Program:exit"?: () => void;
};

/**
 * A rule written against template nodes.
 *
 * @example
 * ```ts
 * const rule: WhipRule = {
 *   meta: { type: "suggestion", docs: { description: "No @html.", recommended: "warn" }, messages: { raw: "Avoid @html." }, schema: [] },
 *   create: (context) => ({ WhipRawHtml: (node) => context.report({ node, messageId: "raw" }) }),
 * };
 * ```
 */
export interface WhipRule {
  readonly meta: WhipRuleMeta;
  create(context: Rule.RuleContext): WhipListener;
}

/**
 * An ESLint rule whose metadata carries the recommended level.
 *
 * @example
 * ```ts
 * const module: WhipRuleModule = defineRule(rule);
 * module.meta.docs.recommended; // "warn"
 * ```
 */
export interface WhipRuleModule extends Rule.RuleModule {
  readonly meta: WhipRuleMeta;
}

/**
 * Turns a template rule into an ESLint rule.
 *
 * @example
 * ```ts
 * export default defineRule({
 *   meta: { type: "problem", docs: { description: "...", recommended: "error" }, messages: { raw: "..." }, schema: [] },
 *   create: (context) => ({ WhipRawHtml: (node) => context.report({ node, messageId: "raw" }) }),
 * });
 * ```
 */
export function defineRule(rule: WhipRule): WhipRuleModule {
  return {
    meta: rule.meta,
    // ESLint calls each visitor with the node whose `type` matches the key, so a visitor typed for its own
    // template node is safe even though ESLint's listener type only lists ESTree node types.
    create: (context) => rule.create(context) as unknown as Rule.RuleListener,
  };
}
