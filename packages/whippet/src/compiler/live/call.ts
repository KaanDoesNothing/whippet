/**
 * Handlers and bindings on component calls (decision 0671): `Select(on:valuechange={...})`, `Dialog(bind:open={x})`.
 * The markup analysis checks and plans them as if they were written on an element, a stand-in that holds only the
 * call's `on:` and `bind:` attributes; code generation then passes the result to the callee as props: `data-w-on`
 * (handlers, placed later by the callee's rest prop), `data-w-bind` and `data-w-cap`, and the bound prop's value.
 */
import type { AttributeNode, ComponentCall, Element } from "../ast";

const standIns = new WeakMap<ComponentCall, Element>();
const made = new WeakSet<Element>();

/**
 * Whether a call has handlers or bindings, which travel to the callee.
 *
 * @example
 * ```ts
 * if (hasForwarded(call)) plan(callElement(call));
 * ```
 */
export function hasForwarded(call: ComponentCall): boolean {
  return call.attributes.some((attribute) => attribute.kind === "EventHandler" || attribute.kind === "Binding");
}

/**
 * The stand-in element of a call: the same object every time, so the analysis and code generation agree on it.
 *
 * @example
 * ```ts
 * plan.elements.get(callElement(call)); // the plan of the call's handlers
 * ```
 */
export function callElement(call: ComponentCall): Element {
  let found = standIns.get(call);
  if (found === undefined) {
    found = {
      kind: "Element",
      name: "div",
      nameSpan: call.nameSpan,
      classes: [],
      id: null,
      attributes: call.attributes.filter(
        (attribute) => attribute.kind === "EventHandler" || attribute.kind === "Binding",
      ),
      children: [],
      span: call.span,
    };
    standIns.set(call, found);
    made.add(found);
  }
  return found;
}

/**
 * Whether `element` is the stand-in of a call, whose `bind:` may name any prop.
 *
 * @example
 * ```ts
 * isCallElement(callElement(call)); // true
 * ```
 */
export function isCallElement(element: Element): boolean {
  return made.has(element);
}

/**
 * The call with its `on:` and `bind:` replaced by the props the stand-in's rewritten attributes give: everything
 * the stand-in got except its own attributes, which a call has no use for.
 *
 * @example
 * ```ts
 * withForwarded(call, planned(plan, callElement(call), ep, true));
 * ```
 */
export function withForwarded(call: ComponentCall, attributes: readonly AttributeNode[]): ComponentCall {
  const kept = call.attributes.filter((attribute) => attribute.kind !== "EventHandler" && attribute.kind !== "Binding");
  return { ...call, attributes: [...kept, ...attributes] };
}

/**
 * The `data-w-on` entry of a binding on a component call (decision 0671): the callee's `<prop>change` event writes
 * its `detail` to the bound path.
 *
 * @example
 * ```ts
 * bindEntry("open", "open"); // '{ event: "openchange", modifiers: [], bind: "open" }'
 * ```
 */
export function bindEntry(property: string, path: string): string {
  return `{ event: ${JSON.stringify(`${property}change`)}, modifiers: [], bind: ${JSON.stringify(path)} }`;
}

/**
 * The code of a `data-w-on` value: JSON of the entries, or for a call (decision 0671) a `$w.forward` that waits for
 * the callee to place them, with the depth of this component's root (`$$d`).
 *
 * @example
 * ```ts
 * handlersCode(["{ event: \"click\", modifiers: [], fn: 0 }"], false); // "$w.json([...])"
 * ```
 */
export function handlersCode(entries: readonly string[], call: boolean): string {
  return call ? `$w.forward([${entries.join(", ")}], $$d)` : `$w.json([${entries.join(", ")}])`;
}
