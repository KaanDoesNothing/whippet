/**
 * Elements of a live component as the browser runtime sees them (decisions 0170 and 0171). Handlers, bindings
 * and `pending()` become `data-w-on`, `data-w-bind` and `data-w-pending`; the element keeps what the server
 * renders: a bound input its current value, a `pending()` attribute its value while nothing runs (`false`).
 *
 * The result is an ordinary element, so attribute code generation, escaping and the value rules apply unchanged.
 */
import type { Attribute, AttributeNode, Code, Element } from "../ast";
import { tagName } from "../codegen/html";
import type { Span } from "../diagnostics";
import { bindEntry, handlersCode } from "./call";
import { actionCall, pendingCall } from "./markup";

/** Code for a value computed at render time, without a position of its own. */
function generated(code: string, span: Span): Code {
  return { kind: "Code", code, span, lineStarts: [span.start.offset] };
}

function literal(name: string, text: string, near: AttributeNode): Attribute {
  return { kind: "Attribute", name, value: { kind: "Template", parts: [text], span: near.span }, span: near.span };
}

/**
 * The `data-w-on` entry for one handler: the event, its modifiers, the action and the argument values the
 * server computes while rendering. Each argument is the value of the expression as written, so
 * `edit(user.id)` sends the number and never the `user` object.
 *
 * @example
 * ```ts
 * onEntry(handler); // '{ event: "click", modifiers: [], action: "edit", args: [(user.id)] }'
 * ```
 */
export function onEntry(handler: Extract<AttributeNode, { kind: "EventHandler" }>): string {
  const call = actionCall(handler.handler);
  const args = (call?.args ?? []).map((arg) => {
    const source = handler.handler.code.slice(arg.start, arg.end);
    return `(${source}${source.includes("//") ? "\n" : ""})`;
  });
  return (
    `{ event: ${JSON.stringify(handler.event)}, modifiers: ${JSON.stringify(handler.modifiers)}, ` +
    `action: ${JSON.stringify(call?.action ?? "")}, args: [${args.join(", ")}] }`
  );
}

/** Elements whose `bind:value` the server cannot show with a `value` attribute. */
const VALUE_IN_CONTENT: ReadonlySet<string> = new Set(["select", "textarea"]);

/**
 * Rewrites the live parts of an element. Elements without handlers, bindings or `pending()` come back as they
 * are. `key` is the `@for` key of the loop this element is the direct child of, written as `data-w-key` so the
 * runtime can match items when it morphs. For the stand-in of a component call (`call`, decision 0671) the
 * handlers wait in a `$w.forward` for the callee to place them, and bindings also listen to `<prop>change`.
 *
 * @example
 * ```ts
 * liveElement(button, null).attributes.map((a) => a.kind === "Attribute" && a.name); // [..., "data-w-on"]
 * ```
 */
export function liveElement(element: Element, key: Code | null, call = false): Element {
  const handlers: string[] = [];
  const bindings: string[] = [];
  const pending: string[] = [];
  const attributes: AttributeNode[] = [];
  const tag = tagName(element.name).toLowerCase();
  for (const attribute of element.attributes) {
    if (attribute.kind === "EventHandler") {
      handlers.push(onEntry(attribute));
    } else if (attribute.kind === "Binding") {
      const path = attribute.target.code.replace(/\s+/g, "");
      if (call) handlers.push(bindEntry(attribute.property, path));
      if (!call || attribute.property === "value" || attribute.property === "checked") {
        bindings.push(`${attribute.property}:${path}`);
      }
      if (attribute.property === "checked" || !VALUE_IN_CONTENT.has(tag)) {
        attributes.push({ kind: "Attribute", name: attribute.property, value: attribute.target, span: attribute.span });
      }
    } else if (attribute.kind === "Attribute" && attribute.value?.kind === "Code" && pendingCall(attribute.value)) {
      const found = pendingCall(attribute.value);
      pending.push(`${attribute.name}:${found?.action?.name ?? ""}`);
      // While no action runs, `pending()` is false; the runtime keeps it up to date from then on.
      attributes.push({ ...attribute, value: generated("false", attribute.value.span) });
    } else {
      attributes.push(attribute);
    }
  }
  if (key !== null) attributes.push({ kind: "Attribute", name: "data-w-key", value: key, span: key.span });
  const first = element.attributes[0];
  if (first !== undefined) {
    if (handlers.length > 0) {
      const value = generated(handlersCode(handlers, call), first.span);
      attributes.push({ kind: "Attribute", name: "data-w-on", value, span: first.span });
    }
    if (bindings.length > 0) attributes.push(literal("data-w-bind", bindings.join(" "), first));
    if (pending.length > 0) attributes.push(literal("data-w-pending", pending.join(" "), first));
  }
  return { ...element, attributes };
}

/**
 * Whether an element has anything {@link liveElement} rewrites.
 *
 * @example
 * ```ts
 * if (needsRewrite(element)) element = liveElement(element, null);
 * ```
 */
export function needsRewrite(element: Element): boolean {
  return element.attributes.some(
    (attribute) =>
      attribute.kind === "EventHandler" ||
      attribute.kind === "Binding" ||
      (attribute.kind === "Attribute" && attribute.value?.kind === "Code" && attribute.value.code.includes("pending")),
  );
}
