/**
 * The server paths a live component's template binds (decision 0320). The action endpoint accepts a binding only
 * for one of these exact paths, so a browser can propose `form.name` when the template has
 * `bind:value={form.name}`, but never `form.id`, even though `form`'s schema declares it.
 */
import type { File, MarkupNode } from "../ast";
import { bindingPath } from "./markup";

function collect(nodes: readonly MarkupNode[], schemaStates: ReadonlySet<string>, out: Set<string>): void {
  for (const node of nodes) {
    switch (node.kind) {
      case "Element":
      case "ComponentCall":
        // A binding on a call (decision 0671) writes its path as one on an element does.
        for (const attribute of node.attributes) {
          if (attribute.kind !== "Binding") continue;
          const path = bindingPath(attribute.target);
          if (path !== null && schemaStates.has(path[0] ?? "")) out.add(path.join("."));
        }
        collect(node.children, schemaStates, out);
        if (node.kind === "ComponentCall") for (const slot of node.slots) collect(slot.children, schemaStates, out);
        break;
      case "If":
        for (const branch of node.branches) collect(branch.children, schemaStates, out);
        break;
      case "For":
        collect(node.children, schemaStates, out);
        if (node.empty !== null) collect(node.empty, schemaStates, out);
        break;
      case "Match":
        for (const item of node.cases) collect(item.children, schemaStates, out);
        if (node.defaultCase !== null) collect(node.defaultCase, schemaStates, out);
        break;
      // `@component` bodies cannot see server state (WHIP3013), so they bind nothing the server accepts.
      default:
        break;
    }
  }
}

/**
 * Every dotted path of server state with a `t` schema that a `bind:` in the template writes, sorted.
 *
 * @example
 * ```ts
 * // state form: t.Object({ id: t.Integer(), name: t.String() }) … input(bind:value={form.name})
 * boundPaths(file); // ["form.name"]
 * ```
 */
export function boundPaths(file: File): string[] {
  const schemaStates = new Set(
    (file.server?.declarations ?? []).flatMap((d) => (d.kind === "State" && d.schema !== null ? [d.name] : [])),
  );
  const out = new Set<string>();
  collect(file.body, schemaStates, out);
  return [...out].sort();
}
