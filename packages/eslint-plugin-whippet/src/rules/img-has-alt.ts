/**
 * `img-has-alt`: screen readers need an `alt` text for every image; decorative images take `alt=""`.
 */
import { defineRule } from "./define";
import { findAttribute, hasSpread } from "./utils";

export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require `alt` on `img` elements.",
      recommended: "error",
    },
    messages: {
      missing: 'This image has no `alt` text. Describe it, or write `alt=""` if it is decorative.',
    },
    schema: [],
  },
  create(context) {
    return {
      WhipElement(node) {
        if (node.name.toLowerCase() !== "img") return;
        if (findAttribute(node.attributes, "alt") !== undefined || hasSpread(node.attributes)) return;
        context.report({
          loc: { start: node.loc.start, end: context.sourceCode.getLocFromIndex(node.headEnd) },
          messageId: "missing",
        });
      },
    };
  },
});
