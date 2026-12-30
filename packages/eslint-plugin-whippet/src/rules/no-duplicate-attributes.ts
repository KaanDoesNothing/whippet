/**
 * `no-duplicate-attributes`: the same attribute written twice on one element or component call. Only one
 * value can win, so the other is a mistake. The fix removes the later one.
 */
import type { WhipAttributeNode, WhipComponentCall, WhipElement } from "../parser/nodes";
import { defineRule } from "./define";
import { removalRange } from "./utils";

/** The name an attribute sets, or `null` for a spread. HTML attribute names ignore case. */
function attributeKey(attribute: WhipAttributeNode, html: boolean): string | null {
  switch (attribute.type) {
    case "WhipAttribute":
      return html ? attribute.name.toLowerCase() : attribute.name;
    case "WhipClassToggle":
      return `.${attribute.className}`;
    case "WhipStyleProperty":
      return `style:${attribute.property.toLowerCase()}`;
    case "WhipBinding":
      return `bind:${attribute.property}`;
    case "WhipEventHandler":
      return ["on:" + attribute.event, ...attribute.modifiers].join(".");
    case "WhipSpread":
      return null;
    case "WhipTransition":
      return `${attribute.direction === "both" ? "transition" : attribute.direction}:${attribute.name}`;
    case "WhipAnimate":
      return `animate:${attribute.name}`;
  }
}

function display(attribute: WhipAttributeNode, key: string): string {
  return attribute.type === "WhipAttribute" ? attribute.name : key;
}

export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow writing the same attribute twice on one element.",
      recommended: "error",
    },
    fixable: "code",
    messages: {
      duplicate: "`{{name}}` is already set on this element. Remove one of them.",
      duplicateId: "This element already has an id from `#{{id}}`. Remove one of them.",
    },
    schema: [],
  },
  create(context) {
    const check = (node: WhipElement | WhipComponentCall): void => {
      const html = node.type === "WhipElement";
      const seen = new Set<string>();
      for (const attribute of node.attributes) {
        const key = attributeKey(attribute, html);
        if (key === null) continue;
        const shorthandId = node.type === "WhipElement" && key === "id" ? node.elementId : null;
        if (seen.has(key) || shorthandId !== null) {
          const range = removalRange(node.attributes, attribute);
          context.report({
            node: attribute,
            ...(shorthandId === null
              ? { messageId: "duplicate", data: { name: display(attribute, key) } }
              : { messageId: "duplicateId", data: { id: shorthandId } }),
            // Removing the only attribute would leave `()`; that case is left to the author.
            ...(node.attributes.length > 1 ? { fix: (fixer) => fixer.removeRange(range) } : {}),
          });
        }
        seen.add(key);
      }
    };
    return { WhipElement: check, WhipComponentCall: check };
  },
});
