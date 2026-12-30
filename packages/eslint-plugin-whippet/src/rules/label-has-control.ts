/**
 * `label-has-control`: a `label` must name a form control, either by containing it or through `for`.
 * Content the rule cannot see (a component, `@children`, `@render`, `@html`) is given the benefit of the
 * doubt.
 */
import type { WhipNode } from "../parser/nodes";
import { defineRule } from "./define";
import { descendants, findAttribute, hasSpread } from "./utils";

const CONTROLS = new Set(["input", "select", "textarea", "button", "meter", "output", "progress"]);
const OPAQUE = new Set<WhipNode["type"]>(["WhipComponentCall", "WhipChildren", "WhipRender", "WhipRawHtml"]);

export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require each `label` to contain a form control or point at one with `for`.",
      recommended: "error",
    },
    messages: {
      missing:
        "This label has no control. Put the `input`, `select` or `textarea` inside it, or add `for` with the control's id.",
    },
    schema: [],
  },
  create(context) {
    return {
      WhipElement(node) {
        if (node.name.toLowerCase() !== "label") return;
        if (findAttribute(node.attributes, "for") !== undefined || hasSpread(node.attributes)) return;
        const labelled = descendants(node).some(
          (n) => OPAQUE.has(n.type) || (n.type === "WhipElement" && CONTROLS.has(n.name.toLowerCase())),
        );
        if (labelled) return;
        context.report({
          loc: { start: node.loc.start, end: context.sourceCode.getLocFromIndex(node.headEnd) },
          messageId: "missing",
        });
      },
    };
  },
});
