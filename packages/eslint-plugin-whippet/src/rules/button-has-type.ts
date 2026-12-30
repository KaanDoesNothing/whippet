/**
 * `button-has-type`: a `button` without `type` submits its form, which is rarely what a button in a live
 * component means. Suggestions add `type="button"` or `type="submit"`.
 */
import type { Rule } from "eslint";
import type { WhipElement } from "../parser/nodes";
import { defineRule } from "./define";
import { findAttribute, hasSpread } from "./utils";

/** A fix that adds `type="..."` as the first attribute. */
function addType(node: WhipElement, source: string, type: string): Rule.ReportFixer {
  return (fixer) => {
    const first = node.attributes[0];
    if (first !== undefined) return fixer.insertTextBeforeRange(first.range, `type="${type}" `);
    if (source[node.headEnd] === "(") {
      return fixer.insertTextAfterRange([node.headEnd, node.headEnd + 1], `type="${type}"`);
    }
    return fixer.insertTextAfterRange([node.headEnd, node.headEnd], `(type="${type}")`);
  };
}

export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require an explicit `type` on `button` elements.",
      recommended: "error",
    },
    hasSuggestions: true,
    messages: {
      missing: 'This button has no `type`, so it submits its form. Add `type="button"` or `type="submit"`.',
      addButton: 'Add `type="button"`.',
      addSubmit: 'Add `type="submit"`.',
    },
    schema: [],
  },
  create(context) {
    const source = context.sourceCode.text;
    return {
      WhipElement(node) {
        if (node.name.toLowerCase() !== "button") return;
        if (findAttribute(node.attributes, "type") !== undefined || hasSpread(node.attributes)) return;
        context.report({
          loc: { start: node.loc.start, end: context.sourceCode.getLocFromIndex(node.headEnd) },
          messageId: "missing",
          suggest: [
            { messageId: "addButton", fix: addType(node, source, "button") },
            { messageId: "addSubmit", fix: addType(node, source, "submit") },
          ],
        });
      },
    };
  },
});
