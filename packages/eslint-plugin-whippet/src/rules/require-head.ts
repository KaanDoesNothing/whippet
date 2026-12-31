/**
 * `require-head`: a layout (`_layout.whip`), or a template with a live or client component of its own, that writes
 * the document's `head` must hold `@whippetHead`. It links the page's styles and, on pages with a live or client
 * component, the browser runtime (decisions 0192 and 0485); without it those components render but do nothing in
 * the browser. A standalone document without such components, rendered by hand, may write its own head.
 */
import { basename } from "node:path";
import { defineRule } from "./define";
import type { WhipElement } from "../parser/nodes";

export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require `@whippetHead` in a layout, or a live or client template, that writes the `head` element.",
      recommended: "warn",
    },
    messages: {
      missing:
        "This head has no `@whippetHead`, so pages using it get no styles and their live and client components do " +
        "nothing in the browser. Add `@whippetHead` inside `head`.",
    },
    schema: [],
  },
  create(context) {
    const heads: WhipElement[] = [];
    let found = false;
    let interactive = false;
    return {
      WhipElement(node) {
        if (node.name.toLowerCase() === "head") heads.push(node);
      },
      WhipHead() {
        found = true;
      },
      WhipServer() {
        interactive = true;
      },
      WhipClient() {
        interactive = true;
      },
      "Program:exit"() {
        if (found || (!interactive && basename(context.filename) !== "_layout.whip")) return;
        for (const node of heads) {
          context.report({
            loc: { start: node.loc.start, end: context.sourceCode.getLocFromIndex(node.headEnd) },
            messageId: "missing",
          });
        }
      },
    };
  },
});
