/**
 * `require-guard`: anyone holding a page's snapshot can call its actions, and a snapshot can be replayed
 * until it expires. A `guard` runs before every action, so it is the place to check who is calling.
 */
import { child } from "../parser/es-node";
import { defineRule } from "./define";

export default defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description: "Require a `guard` in components that declare actions.",
      recommended: "warn",
    },
    messages: {
      missing:
        "Action `{{name}}` runs for anyone who has this page's snapshot. Add a `guard` to `@server` that checks the caller, or disable this rule for public components.",
    },
    schema: [],
  },
  create(context) {
    return {
      WhipServer(node) {
        if (node.body.some((d) => d.type === "WhipGuard")) return;
        for (const action of node.body) {
          if (action.type !== "WhipAction") continue;
          context.report({ node: child(action.function, "id"), messageId: "missing", data: { name: action.name } });
        }
      },
    };
  },
});
