/**
 * `prefer-class-shorthand`: `div(class="card")` reads better as `.card`. Only plain class names can become
 * shorthand; values with expressions or characters such as `:` stay attributes.
 */
import { defineRule } from "./define";
import { findAttribute, removalRange, staticText } from "./utils";

const SHORTHAND_CLASS = /^[\w-]+$/;

export default defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description: "Prefer `.class` shorthand over a static `class` attribute.",
      recommended: "off",
    },
    fixable: "code",
    messages: {
      shorthand: "Write these classes as shorthand: `{{shorthand}}`.",
    },
    schema: [],
  },
  create(context) {
    const source = context.sourceCode.text;
    return {
      WhipElement(node) {
        const attribute = findAttribute(node.attributes, "class");
        if (attribute === undefined) return;
        const text = staticText(attribute.value);
        if (text === null) return;
        const classes = text.split(/\s+/).filter((c) => c !== "");
        if (classes.length === 0 || !classes.every((c) => SHORTHAND_CLASS.test(c))) return;
        const shorthand = classes.map((c) => `.${c}`).join("");
        context.report({
          node: attribute,
          messageId: "shorthand",
          data: { shorthand },
          fix(fixer) {
            if (node.attributes.length === 1 && source[node.headEnd] === "(") {
              const close = source.indexOf(")", attribute.range[1]);
              return fixer.replaceTextRange([node.headEnd, close + 1], shorthand);
            }
            return [
              fixer.insertTextAfterRange([node.headEnd, node.headEnd], shorthand),
              fixer.removeRange(removalRange(node.attributes, attribute)),
            ];
          },
        });
      },
    };
  },
});
