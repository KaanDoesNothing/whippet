/**
 * `no-sensitive-state`: snapshots are signed, not encrypted, so users can read every state value and the
 * props of a live component. Client state is sent to the browser as JSON. A value named like a password,
 * token or secret should stay on the server: read it in a `load` or an action instead (decision 0063).
 */
import type { EsNode } from "../parser/es-node";
import type { WhipProp } from "../parser/nodes";
import { defineRule } from "./define";
import { isSensitiveName } from "./sensitive-names";

function nameOf(id: EsNode): string {
  return typeof id.name === "string" ? id.name : "";
}

export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow state and live-component props named like a password, token or secret.",
      recommended: "error",
    },
    messages: {
      state:
        "`{{name}}` looks sensitive, and state is readable in the browser: snapshots are signed, not encrypted. Keep it on the server, in a `load` or an action.",
      prop: "`{{name}}` looks sensitive, and the props of a live component are readable in its snapshot. Pass an id and look the value up on the server.",
    },
    schema: [],
  },
  create(context) {
    const props: WhipProp[] = [];
    let live = false;
    return {
      WhipState(node) {
        const name = nameOf(node.id);
        if (isSensitiveName(name)) context.report({ node: node.id, messageId: "state", data: { name } });
      },
      WhipProp(node) {
        props.push(node);
      },
      WhipServer() {
        live = true;
      },
      "Program:exit"() {
        if (!live) return;
        for (const prop of props) {
          const name = nameOf(prop.id);
          if (isSensitiveName(name)) context.report({ node: prop.id, messageId: "prop", data: { name } });
        }
      },
    };
  },
});
