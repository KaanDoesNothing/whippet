/**
 * Every rule of the plugin, by name.
 */
import buttonHasType from "./button-has-type";
import type { WhipRuleModule } from "./define";
import imgHasAlt from "./img-has-alt";
import labelHasControl from "./label-has-control";
import noDuplicateAttributes from "./no-duplicate-attributes";
import noLargeState from "./no-large-state";
import noRawHtml from "./no-raw-html";
import noSensitiveState from "./no-sensitive-state";
import noUnusedState from "./no-unused-state";
import preferClassShorthand from "./prefer-class-shorthand";
import requireGuard from "./require-guard";
import requireHead from "./require-head";
import validKey from "./valid-key";

/**
 * The rules, keyed by name. Each rule's `meta.docs.recommended` is its level in `configs.recommended`
 * (`"error"`, `"warn"` or `"off"`), so the docs can build the rule table from this object alone.
 *
 * @example
 * ```ts
 * import { rules } from "eslint-plugin-whippet";
 *
 * for (const [name, rule] of Object.entries(rules)) console.log(name, rule.meta.docs.recommended);
 * ```
 */
export const rules = {
  "no-raw-html": noRawHtml,
  "require-guard": requireGuard,
  "no-sensitive-state": noSensitiveState,
  "no-unused-state": noUnusedState,
  "no-large-state": noLargeState,
  "valid-key": validKey,
  "no-duplicate-attributes": noDuplicateAttributes,
  "button-has-type": buttonHasType,
  "img-has-alt": imgHasAlt,
  "label-has-control": labelHasControl,
  "prefer-class-shorthand": preferClassShorthand,
  "require-head": requireHead,
} satisfies Record<string, WhipRuleModule>;

/**
 * A rule name.
 *
 * @example
 * ```ts
 * const name: RuleName = "no-raw-html";
 * ```
 */
export type RuleName = keyof typeof rules;
