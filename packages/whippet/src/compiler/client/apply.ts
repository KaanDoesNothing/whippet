/**
 * Applies a component's {@link ClientPlan} to its syntax tree before code generation (decisions 0261 and 0270).
 * The result is an ordinary tree: browser parts become `data-w-*` attributes whose values are literal text or
 * generated code, so the usual attribute code generation, value rules and escaping apply unchanged.
 *
 * - Handlers become one `data-w-on` list of entries: `{ event, modifiers, fn }` for functions of the client module,
 *   or the milestone 5 `{ event, modifiers, action, args }` for a handler that only calls an action.
 * - `show` becomes `hidden` as the server computes it, so nothing flashes, plus `data-w-show`.
 * - Browser attributes, class toggles and style properties keep the value the server computes for the first
 *   render, and their functions go into `data-w-attr`, `data-w-class` and `data-w-style`; text into `data-w-text`.
 * - Transitions become `data-w-transition`, `data-w-in` and `data-w-out`, `animate:flip` becomes `data-w-flip`
 *   (decision 0351): JSON the server writes, or the index of a function for options that use client values.
 * - Captured server values go into the element's own `data-w-cap` (JSON keyed by exact path).
 * - The component's root gets `data-w-client` and `data-w-state`: its single top-level element, or a wrapper
 *   `div` marked `data-w-wrap` around everything.
 */
import type {
  Animate,
  Attribute,
  AttributeNode,
  Binding,
  Code,
  Element,
  File,
  MarkupNode,
  Template,
  Text,
  Transition,
} from "../ast";
import type { Span } from "../diagnostics";
import { onEntry } from "../live/element";
import { tagName } from "../codegen/html";
import type { ClientPlan, ElementPlan } from "./plan";
import { motionAttribute } from "./transitions";

/** Code computed at render time, placed at `span` for diagnostics only. */
function generated(code: string, span: Span): Code {
  return { kind: "Code", code, span, lineStarts: [span.start.offset] };
}

function literal(name: string, text: string, span: Span): Attribute {
  return { kind: "Attribute", name, value: { kind: "Template", parts: [text], span }, span };
}

function dynamic(name: string, code: string, span: Span): Attribute {
  return { kind: "Attribute", name, value: generated(code, span), span };
}

/** Elements whose `bind:value` the server cannot show with a `value` attribute (decision 0171). */
const VALUE_IN_CONTENT: ReadonlySet<string> = new Set(["select", "textarea"]);

function serverCode(plan: ClientPlan, code: Code): Code {
  const server = plan.server.get(code);
  return server === undefined ? code : { ...code, code: server };
}

function serverTemplate(plan: ClientPlan, template: Template): Template {
  if (!template.parts.some((part) => typeof part !== "string" && plan.server.has(part))) return template;
  return {
    ...template,
    parts: template.parts.map((part) => (typeof part === "string" ? part : serverCode(plan, part))),
  };
}

function serverValue<V extends Template | Code>(plan: ClientPlan, value: V): V {
  // Both branches keep the kind of `value`: a Code stays a Code, a Template a Template.
  return (value.kind === "Code" ? serverCode(plan, value) : serverTemplate(plan, value)) as V;
}

/**
 * A transition's attribute: `["fade"]`, `["fly", {"y":16}]` (options the server computed), `["fly", 3]` (a function
 * of the client module computes them), `["css", "toast"]` or `["use", {...}]` (decision 0351).
 */
function motion(plan: ClientPlan, attribute: Transition | Animate, fn: number | null): Attribute {
  const { span } = attribute;
  if (attribute.kind === "Animate") {
    if (fn !== null) return literal("data-w-flip", String(fn), span);
    if (attribute.options === null) return literal("data-w-flip", "{}", span);
    return dynamic("data-w-flip", `$w.json(${operand(serverCode(plan, attribute.options).code)})`, span);
  }
  const name = motionAttribute(attribute.direction);
  const head = JSON.stringify(attribute.name);
  const { value } = attribute;
  if (fn !== null) return literal(name, `[${head},${String(fn)}]`, span);
  if (value === null) return literal(name, `[${head}]`, span);
  if (value.kind === "Template") {
    // Analysis accepted only literal text for `css` (WHIP3019).
    const text = value.parts.filter((part) => typeof part === "string").join("");
    return literal(name, JSON.stringify([attribute.name, text]), span);
  }
  return dynamic(name, `$w.json([${head}, ${operand(serverCode(plan, value).code)}])`, span);
}

/** Code as an operand, safe against a trailing `//` comment. */
function operand(code: string): string {
  return `(${code}${code.includes("//") ? "\n" : ""})`;
}

/** `name:fn name:fn` for one of the `data-w-attr`, `data-w-class` and `data-w-style` lists. */
function entries(list: readonly [string, number][]): string {
  return list.map(([name, fn]) => `${name}:${String(fn)}`).join(" ");
}

function bindingAttribute(binding: Binding, tag: string): Attribute | null {
  if (binding.property !== "checked" && VALUE_IN_CONTENT.has(tag)) return null;
  return { kind: "Attribute", name: binding.property, value: binding.target, span: binding.span };
}

/** The attributes of a planned element, with the browser parts as `data-w-*`. */
function planned(plan: ClientPlan, element: Element, ep: ElementPlan): AttributeNode[] {
  const tag = tagName(element.name).toLowerCase();
  const out: AttributeNode[] = [];
  const on: string[] = [];
  const bind: string[] = [];
  const attrs: [string, number][] = [];
  const classes: [string, number][] = [];
  const styles: [string, number][] = [];
  for (const attribute of element.attributes) {
    switch (attribute.kind) {
      case "EventHandler": {
        const fn = ep.handlers.get(attribute);
        const modifiers = JSON.stringify(attribute.modifiers);
        on.push(
          fn === null || fn === undefined
            ? onEntry(attribute)
            : `{ event: ${JSON.stringify(attribute.event)}, modifiers: ${modifiers}, fn: ${String(fn)} }`,
        );
        break;
      }
      case "Binding": {
        bind.push(`${attribute.property}:${attribute.target.code.replace(/\s+/g, "")}`);
        const value = bindingAttribute(attribute, tag);
        if (value !== null) out.push(value);
        break;
      }
      case "Attribute": {
        if (attribute === ep.modal) break;
        if (attribute === ep.show?.attribute && attribute.value?.kind === "Code") {
          const test = serverCode(plan, attribute.value);
          out.push(dynamic("hidden", `!(${test.code}${test.code.includes("//") ? "\n" : ""})`, attribute.span));
          break;
        }
        const fn = ep.values.get(attribute);
        if (fn !== undefined) attrs.push([attribute.name, fn]);
        out.push(attribute.value === null ? attribute : { ...attribute, value: serverValue(plan, attribute.value) });
        break;
      }
      case "ClassToggle": {
        const fn = ep.values.get(attribute);
        if (fn !== undefined) classes.push([attribute.className, fn]);
        out.push({ ...attribute, expression: serverCode(plan, attribute.expression) });
        break;
      }
      case "StyleProperty": {
        const fn = ep.values.get(attribute);
        if (fn !== undefined) styles.push([attribute.property, fn]);
        out.push({ ...attribute, value: serverValue(plan, attribute.value) });
        break;
      }
      case "Spread":
        out.push(attribute);
        break;
      case "Transition":
      case "Animate": {
        const fn = ep.motion.get(attribute);
        // An attribute analysis refused has no entry; nothing is written for it.
        if (fn !== undefined) out.push(motion(plan, attribute, fn));
        break;
      }
    }
  }
  const span = element.span;
  if (on.length > 0) out.push(dynamic("data-w-on", `$w.json([${on.join(", ")}])`, span));
  if (bind.length > 0) out.push(literal("data-w-bind", bind.join(" "), span));
  if (typeof ep.show?.fn === "number") out.push(literal("data-w-show", String(ep.show.fn), span));
  if (ep.text !== null) out.push(literal("data-w-text", String(ep.text), span));
  if (attrs.length > 0) out.push(literal("data-w-attr", entries(attrs), span));
  if (classes.length > 0) out.push(literal("data-w-class", entries(classes), span));
  if (styles.length > 0) out.push(literal("data-w-style", entries(styles), span));
  if (ep.modal !== null) out.push({ kind: "Attribute", name: "data-w-modal", value: null, span: ep.modal.span });
  if (ep.captures.size > 0) {
    const values = [...ep.captures].map((key) => `${JSON.stringify(key)}: (${key}${key.includes("//") ? "\n" : ""})`);
    out.push(dynamic("data-w-cap", `$w.json({ ${values.join(", ")} })`, span));
  }
  return out;
}

function text(plan: ClientPlan, node: Text): Text {
  const content = serverTemplate(plan, node.content);
  return content === node.content ? node : { ...node, content };
}

function nodes(plan: ClientPlan, list: readonly MarkupNode[]): MarkupNode[] {
  return list.map((node) => markup(plan, node));
}

function markup(plan: ClientPlan, node: MarkupNode): MarkupNode {
  switch (node.kind) {
    case "Element": {
      const ep = plan.elements.get(node);
      const children = nodes(plan, node.children);
      return ep === undefined ? { ...node, children } : { ...node, attributes: planned(plan, node, ep), children };
    }
    case "Text":
      return text(plan, node);
    case "ComponentCall":
      return {
        ...node,
        children: nodes(plan, node.children),
        slots: node.slots.map((slot) => ({ ...slot, children: nodes(plan, slot.children) })),
      };
    case "If":
      return {
        ...node,
        branches: node.branches.map((branch) => ({ ...branch, children: nodes(plan, branch.children) })),
      };
    case "For":
      return {
        ...node,
        children: nodes(plan, node.children),
        empty: node.empty === null ? null : nodes(plan, node.empty),
      };
    case "Match":
      return {
        ...node,
        cases: node.cases.map((matchCase) => ({ ...matchCase, children: nodes(plan, matchCase.children) })),
        defaultCase: node.defaultCase === null ? null : nodes(plan, node.defaultCase),
      };
    case "LocalComponent":
      return { ...node, children: nodes(plan, node.children) };
    default:
      return node;
  }
}

/** Nodes that write nothing where they stand: they never decide where the root goes. */
const SILENT: ReadonlySet<MarkupNode["kind"]> = new Set(["Let", "LocalComponent"]);

/** `data-w-client` and, with client state, `data-w-state` from the server's values of the state. */
function rootAttributes(file: File, id: string, span: Span): Attribute[] {
  const states = file.client?.states ?? [];
  const out = [literal("data-w-client", id, span)];
  if (states.length > 0) {
    out.push(dynamic("data-w-state", `$w.json({ ${states.map((state) => state.name).join(", ")} })`, span));
  }
  return out;
}

/** The body with the client root: on its single top-level element, or a `data-w-wrap` div around it. */
function withRoot(file: File, body: readonly MarkupNode[], id: string): MarkupNode[] {
  const shown = body.filter((node) => !SILENT.has(node.kind) && node.kind !== "Doctype");
  const single = shown.length === 1 ? shown[0] : undefined;
  if (single?.kind === "Element") {
    return body.map((node) =>
      node === single
        ? { ...single, attributes: [...single.attributes, ...rootAttributes(file, id, single.span)] }
        : node,
    );
  }
  const doctypes = body.filter((node) => node.kind === "Doctype");
  const wrap: Element = {
    kind: "Element",
    name: "div",
    nameSpan: file.span,
    classes: [],
    id: null,
    attributes: [
      { kind: "Attribute", name: "data-w-wrap", value: null, span: file.span },
      ...rootAttributes(file, id, file.span),
    ],
    children: body.filter((node) => node.kind !== "Doctype"),
    span: file.span,
  };
  return [...doctypes, wrap];
}

/**
 * The file with its browser code turned into runtime attributes, ready for code generation. `id` is the
 * component id, which `data-w-client` names so the runtime finds the component's client module.
 *
 * @example
 * ```ts
 * const plan = checkMarkup({ source, names: fileNames(file), diagnostics: [] }, file);
 * generateMarkup(applyPlan(file, plan, "views/Users"));
 * ```
 */
export function applyPlan(file: File, plan: ClientPlan, id: string): File {
  const body = nodes(plan, file.body);
  return { ...file, body: plan.browser ? withRoot(file, body, id) : body };
}
