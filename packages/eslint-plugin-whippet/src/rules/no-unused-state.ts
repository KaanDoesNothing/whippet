/**
 * `no-unused-state`: state, loads and actions that nothing reads. Unused state still travels in every
 * snapshot, an unused load still runs before every render, and an unused action is still callable.
 *
 * The parser marks these names as used so that `no-unused-vars` stays quiet about them; this rule makes the
 * Whippet-specific judgment instead, from the references the scope manager found.
 */
import type { Scope } from "eslint";
import { child, type EsNode } from "../parser/es-node";
import { defineRule } from "./define";

function isInside(node: { range?: [number, number] | undefined }, container: EsNode): boolean {
  return node.range !== undefined && node.range[0] >= container.range[0] && node.range[1] <= container.range[1];
}

/**
 * Loads the router reads from a page for its layouts and head tags (decisions 0161, 0214, 0467 and 0922), so a page need not
 * use them itself.
 */
const ROUTER_READ_LOADS: ReadonlySet<string> = new Set(["title", "description", "image", "og", "locales"]);

const isPageFile = (filename: string): boolean => /(^|[\\/])pages[\\/]/.test(filename);

export default defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow state, loads and actions that are never used.",
      recommended: "error",
    },
    messages: {
      state: "State `{{name}}` is never read. Remove it, or use it in the markup or an action.",
      load: "Load `{{name}}` is never read, but it runs before every render. Remove it.",
      action: "Action `{{name}}` is never called, but the browser can still call it. Remove it.",
    },
    schema: [],
  },
  create(context) {
    const moduleScope = (): Scope.Scope | undefined =>
      context.sourceCode.scopeManager.globalScope?.childScopes.find((scope) => scope.type === "module");
    const variable = (name: string): Scope.Variable | undefined => moduleScope()?.set.get(name);
    const report = (
      id: EsNode,
      messageId: "state" | "load" | "action",
      read: (ref: Scope.Reference) => boolean,
    ): void => {
      const name = typeof id.name === "string" ? id.name : "";
      const found = variable(name);
      if (found === undefined || found.references.some(read)) return;
      context.report({ node: id, messageId, data: { name } });
    };
    return {
      WhipState(node) {
        report(node.id, "state", (ref) => ref.isRead());
      },
      WhipLoad(node) {
        const name = typeof node.id.name === "string" ? node.id.name : "";
        if (ROUTER_READ_LOADS.has(name) && isPageFile(context.filename)) return;
        report(node.id, "load", (ref) => ref.isRead());
      },
      WhipAction(node) {
        // A call from the action's own body is recursion, not a use.
        report(child(node.function, "id"), "action", (ref) => ref.isRead() && !isInside(ref.identifier, node.function));
      },
    };
  },
});
