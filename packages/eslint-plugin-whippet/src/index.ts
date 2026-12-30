/**
 * `eslint-plugin-whippet`: a parser that exposes the template tree and the embedded TypeScript of `.whip`
 * files with their original positions, Whippet-specific rules, and a flat `recommended` config.
 *
 * This package is part of an experiment: Whippet was built to see what AI can do.
 */
import type { ESLint, Linter } from "eslint";
import { parser } from "./parser";
import { rules } from "./rules";

export { parser } from "./parser";
export type * from "./parser";
export { rules, type RuleName } from "./rules";
export type { RecommendedLevel, WhipListener, WhipRule, WhipRuleMeta, WhipRuleModule } from "./rules/define";
export { defineRule } from "./rules/define";

const PREFIX = "whippet";

/** Rule levels for `recommended`, read from each rule's `meta.docs.recommended`. */
function recommendedRules(): Linter.RulesRecord {
  const levels: Linter.RulesRecord = {};
  for (const [name, rule] of Object.entries(rules)) {
    if (rule.meta.docs.recommended !== "off") levels[`${PREFIX}/${name}`] = rule.meta.docs.recommended;
  }
  return levels;
}

// Filled below: the recommended config refers to the plugin itself.
const configs: { recommended: Linter.Config[] } = { recommended: [] };

const plugin = {
  meta: { name: "eslint-plugin-whippet", version: "0.0.0" },
  rules,
  configs,
} satisfies ESLint.Plugin;

/**
 * The recommended flat config: the Whippet parser and rules for `**\/*.whip`. Spread it into your config;
 * add your own entries after it to adjust levels or to enable core rules such as `eqeqeq` for `.whip` files.
 *
 * @example
 * ```ts
 * // eslint.config.ts
 * import whippet from "eslint-plugin-whippet";
 *
 * export default [...whippet.configs.recommended];
 * ```
 */
configs.recommended.push({
  name: "whippet/recommended",
  files: ["**/*.whip"],
  plugins: { [PREFIX]: plugin },
  languageOptions: { parser },
  rules: recommendedRules(),
});

/**
 * The plugin: `rules`, `configs.recommended` and `meta`.
 *
 * @example
 * ```ts
 * import whippet from "eslint-plugin-whippet";
 *
 * export default [...whippet.configs.recommended, { files: ["**\/*.whip"], rules: { "whippet/require-guard": "off" } }];
 * ```
 */
export default plugin;
