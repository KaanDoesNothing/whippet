/**
 * `valid-key`: a loop index changes when items are added, removed or moved, so a key built from it lets
 * the browser keep the wrong element's state (focus, typed text) for a row.
 */
import { isEsNode, type EsNode } from "../parser/es-node";
import { defineRule } from "./define";

/** True when `node` is read as a variable here, not used as a property name. */
function isReference(node: EsNode, parent: EsNode | null): boolean {
  if (parent === null) return true;
  if (parent.type === "MemberExpression" && parent.property === node && parent.computed !== true) return false;
  if (parent.type === "Property" && parent.key === node && parent.computed !== true && parent.shorthand !== true) {
    return false;
  }
  return true;
}

/** The identifiers named `name` that `root` reads. */
function references(
  root: EsNode,
  name: string,
  keys: Readonly<Record<string, readonly string[] | undefined>>,
): EsNode[] {
  const found: EsNode[] = [];
  const visit = (node: EsNode, parent: EsNode | null): void => {
    if (node.type === "Identifier" && node.name === name && isReference(node, parent)) found.push(node);
    for (const key of keys[node.type] ?? []) {
      const value = node[key];
      if (Array.isArray(value)) {
        for (const item of value) if (isEsNode(item)) visit(item, node);
      } else if (isEsNode(value)) visit(value, node);
    }
  };
  visit(root, null);
  return found;
}

export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow the loop index in `@for` keys.",
      recommended: "error",
    },
    messages: {
      indexKey:
        "Do not build the key from the loop index `{{name}}`: it changes when items move. Use a stable value from the item, such as its id.",
    },
    schema: [],
  },
  create(context) {
    return {
      WhipFor(node) {
        const { index, key } = node;
        if (index === null || key === null || typeof index.name !== "string") return;
        for (const reference of references(key, index.name, context.sourceCode.visitorKeys)) {
          context.report({ node: reference, messageId: "indexKey", data: { name: index.name } });
        }
      },
    };
  },
});
