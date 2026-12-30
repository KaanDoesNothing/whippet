/**
 * `no-large-state`: a query result kept in `state` is signed into every snapshot and sent with every
 * request, and it goes stale. A `load` runs again before each render and never leaves the server.
 *
 * The rule recognizes a query by the name of the function that initializes the state: `listOrders()`,
 * `await fetchUsers()`, `db.query(...)`. State with a `t.` schema is left alone, because it is meant to be
 * edited in the browser (a form initialized from `getSettings()`, for example).
 */
import { child, isEsNode, type EsNode } from "../parser/es-node";
import { defineRule } from "./define";

const QUERY = /^(?:list|query|fetch|search|select|findAll|findMany|all)(?:[A-Z_]|$)/;

/** The called function's name for `f()`, `await f()` and `a.b.f()`. */
function calleeName(init: EsNode): string | null {
  const call = init.type === "AwaitExpression" && isEsNode(init.argument) ? init.argument : init;
  if (call.type !== "CallExpression") return null;
  const callee = child(call, "callee");
  if (callee.type === "Identifier" && typeof callee.name === "string") return callee.name;
  if (callee.type === "MemberExpression" && callee.computed !== true) {
    const property = child(callee, "property");
    if (typeof property.name === "string") return property.name;
  }
  return null;
}

export default defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow query results in `state`; use `load` instead.",
      recommended: "warn",
    },
    hasSuggestions: true,
    messages: {
      query:
        "`{{name}}` holds the result of `{{callee}}()`, which is sent in every snapshot and goes stale. Use `load`, which runs on the server before every render.",
      useLoad: "Change `state {{name}}` to `load {{name}}`.",
    },
    schema: [],
  },
  create(context) {
    return {
      WhipState(node) {
        if (node.section !== "server" || node.schema !== null) return;
        const callee = calleeName(node.init);
        if (callee === null || !QUERY.test(callee)) return;
        const name = typeof node.id.name === "string" ? node.id.name : "";
        context.report({
          node: node.id,
          messageId: "query",
          data: { name, callee },
          suggest: [
            {
              messageId: "useLoad",
              data: { name },
              fix: (fixer) => fixer.replaceTextRange([node.range[0], node.init.range[0]], `load ${name} = `),
            },
          ],
        });
      },
    };
  },
});
