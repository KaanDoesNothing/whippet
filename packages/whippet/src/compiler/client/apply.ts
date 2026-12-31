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
  RawHtml,
  Template,
  Text,
  Transition,
} from "../ast";
import type { Span } from "../diagnostics";
import { bindEntry, callElement, handlersCode, hasForwarded, withForwarded } from "../live/call";
import { onEntry } from "../live/element";
import { tagName } from "../codegen/html";
import { bindableProps } from "../props";
import { elementPlan, type BlockPlan, type ClientPlan, type ElementPlan } from "./plan";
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

function bindingAttribute(plan: ClientPlan, binding: Binding, tag: string): Attribute | null {
  if (binding.property !== "checked" && VALUE_IN_CONTENT.has(tag)) return null;
  return { kind: "Attribute", name: binding.property, value: serverCode(plan, binding.target), span: binding.span };
}

/** The server values an element's browser code reads, as an object literal keyed by exact path (decision 0270). */
function captureObject(ep: ElementPlan): string {
  const values = [...ep.captures].map((key) => `${JSON.stringify(key)}: (${key}${key.includes("//") ? "\n" : ""})`);
  return `{ ${values.join(", ")} }`;
}

/**
 * The attributes of a planned element, with the browser parts as `data-w-*`. For the stand-in of a component call
 * (`call`, decision 0671) the handlers wait in a `$w.forward` for the callee to place them, and each binding also
 * listens to the callee's `<prop>change` event.
 */
function planned(plan: ClientPlan, element: Element, ep: ElementPlan, call = false): AttributeNode[] {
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
        // A forwarded handler carries its captured values: the callee's element has captures of its own (0671).
        const carried = call && ep.captures.size > 0 ? `, cap: ${captureObject(ep)}` : "";
        on.push(
          fn === null || fn === undefined
            ? onEntry(attribute)
            : `{ event: ${JSON.stringify(attribute.event)}, modifiers: ${modifiers}, fn: ${String(fn)}${carried} }`,
        );
        break;
      }
      case "Binding": {
        const path = attribute.target.code.replace(/\s+/g, "");
        if (call) on.push(bindEntry(attribute.property, path));
        if (!call || attribute.property === "value" || attribute.property === "checked") {
          bind.push(`${attribute.property}:${path}`);
        }
        const value = bindingAttribute(plan, attribute, tag);
        if (value !== null) out.push(value);
        break;
      }
      case "Attribute": {
        if (attribute === ep.modal) break;
        if (attribute === ep.show?.attribute && attribute.value?.kind === "Code") {
          // A closed modal dialog is hidden by the browser; `hidden` would keep one opened by an invoker command
          // (`command="show-modal"`) out of sight and focus until the state caught up (decision 0671).
          if (ep.modal !== null) break;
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
        out.push({ ...attribute, expression: serverCode(plan, attribute.expression) });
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
  if (on.length > 0) out.push(dynamic("data-w-on", handlersCode(on, call), span));
  if (bind.length > 0) out.push(literal("data-w-bind", bind.join(" "), span));
  if (typeof ep.show?.fn === "number") out.push(literal("data-w-show", String(ep.show.fn), span));
  if (ep.text !== null) out.push(literal("data-w-text", String(ep.text), span));
  if (attrs.length > 0) out.push(literal("data-w-attr", entries(attrs), span));
  if (classes.length > 0) out.push(literal("data-w-class", entries(classes), span));
  if (styles.length > 0) out.push(literal("data-w-style", entries(styles), span));
  if (ep.block !== null) out.push(literal("data-w-block", String(ep.block), span));
  if (ep.ranges.length > 0) out.push(literal("data-w-ranges", ep.ranges.join(" "), span));
  if (ep.modal !== null) out.push({ kind: "Attribute", name: "data-w-modal", value: null, span: ep.modal.span });
  if (ep.captures.size > 0 && !call) out.push(dynamic("data-w-cap", `$w.json(${captureObject(ep)})`, span));
  return out;
}

function text(plan: ClientPlan, node: Text): Text {
  const content = serverTemplate(plan, node.content);
  return content === node.content ? node : { ...node, content };
}

/**
 * Applies `plan` to a list of nodes. Besides the runtime attributes, every piece of code with an entry in
 * `plan.server` is replaced by it, control flow included, which is how a client-rendered block gets its browser
 * copy (decision 0501).
 *
 * @example
 * ```ts
 * const browser = applyNodes({ ...plan, server: translations }, [block]);
 * ```
 */
export function applyNodes(plan: ClientPlan, list: readonly MarkupNode[]): MarkupNode[] {
  return list.flatMap((node) => {
    const found = plan.blocks.get(node);
    return found?.range === true ? range(plan, found) : [markup(plan, node)];
  });
}

/** An HTML comment. Not a text node, which would join the text next to it with a space. */
function comment(content: string, span: Span): RawHtml {
  return {
    kind: "RawHtml",
    expression: { kind: "Code", code: JSON.stringify(`<!--${content}-->`), span, lineStarts: [span.start.offset] },
    span,
  };
}

/**
 * A client-rendered block among other children of a list, table or `select` (decision 0593): between the comments
 * `w:N` and `/w:N`, which the runtime morphs between. The element around holds `data-w-ranges` and captures.
 */
function range(plan: ClientPlan, found: BlockPlan): MarkupNode[] {
  const span = found.server.span;
  return [comment(`w:${String(found.fn)}`, span), found.server, comment(`/w:${String(found.fn)}`, span)];
}

const nodes = applyNodes;

/** A client-rendered block: as the server renders it, in its wrapper `div` unless an element holds it. */
function block(plan: ClientPlan, found: BlockPlan): MarkupNode {
  const wrapper = found.wrapper;
  if (wrapper === null) return found.server;
  const ep = plan.elements.get(wrapper);
  const attributes = ep === undefined ? wrapper.attributes : planned(plan, wrapper, ep);
  return { ...wrapper, attributes, children: [found.server] };
}

function markup(plan: ClientPlan, node: MarkupNode): MarkupNode {
  const found = plan.blocks.get(node);
  if (found !== undefined) return block(plan, found);
  switch (node.kind) {
    case "Element": {
      const ep = plan.elements.get(node);
      const children = nodes(plan, node.children);
      // `{expr}(attrs)` in a client block reads the client scope like any other piece (decision 0683).
      const tagged = node.tag === undefined ? node : { ...node, tag: serverCode(plan, node.tag) };
      return ep === undefined ? { ...tagged, children } : { ...tagged, attributes: planned(plan, node, ep), children };
    }
    case "Text":
      return text(plan, node);
    case "ComponentCall": {
      const ep = hasForwarded(node) ? plan.elements.get(callElement(node)) : undefined;
      const call = ep === undefined ? node : withForwarded(node, planned(plan, callElement(node), ep, true));
      return {
        ...call,
        children: nodes(plan, node.children),
        slots: node.slots.map((slot) => ({ ...slot, children: nodes(plan, slot.children) })),
      };
    }
    case "If":
      return {
        ...node,
        branches: node.branches.map((branch) => ({
          ...branch,
          test: branch.test === null ? null : serverCode(plan, branch.test),
          children: nodes(plan, branch.children),
        })),
      };
    case "For":
      return {
        ...node,
        iterable: serverCode(plan, node.iterable),
        children: nodes(plan, node.children),
        empty: node.empty === null ? null : nodes(plan, node.empty),
      };
    case "Match":
      return {
        ...node,
        subject: serverCode(plan, node.subject),
        cases: node.cases.map((matchCase) => ({
          ...matchCase,
          test: serverCode(plan, matchCase.test),
          children: nodes(plan, matchCase.children),
        })),
        defaultCase: node.defaultCase === null ? null : nodes(plan, node.defaultCase),
      };
    case "Await":
      return {
        ...node,
        value: serverCode(plan, node.value),
        children: nodes(plan, node.children),
        pending: node.pending === null ? null : nodes(plan, node.pending),
        catch: node.catch === null ? null : { ...node.catch, children: nodes(plan, node.catch.children) },
      };
    case "LocalComponent":
      return { ...node, children: nodes(plan, node.children) };
    case "Let":
      return { ...node, value: serverCode(plan, node.value) };
    default:
      return node;
  }
}

/** Nodes that write nothing where they stand: they never decide where the root goes. */
const SILENT: ReadonlySet<MarkupNode["kind"]> = new Set(["Let", "LocalComponent"]);

/** `data-w-client` and, with client state, `data-w-state` from the server's values of the state. */
function rootAttributes(file: File, id: string, span: Span): Attribute[] {
  // Bindable props start from the caller's value (decision 0671).
  const states = [...(file.client?.states ?? []).map((state) => state.name), ...bindableProps(file)];
  const out = [literal("data-w-client", id, span)];
  if (states.length > 0) {
    out.push(dynamic("data-w-state", `$w.json({ ${states.join(", ")} })`, span));
  }
  return out;
}

/** The single top-level element that becomes the client root, if the body has one. */
function singleElement(body: readonly MarkupNode[]): Element | null {
  const shown = body.filter((node) => !SILENT.has(node.kind) && node.kind !== "Doctype");
  const single = shown.length === 1 ? shown[0] : undefined;
  return single?.kind === "Element" ? single : null;
}

/** `data-w-cap` of the server values that fetch lines read, for a wrapper root (decision 0500). */
function rootCaptures(plan: ClientPlan, span: Span): Attribute[] {
  if (plan.rootCaptures.size === 0) return [];
  const values = [...plan.rootCaptures].map((key) => `${JSON.stringify(key)}: ${operand(key)}`);
  return [dynamic("data-w-cap", `$w.json({ ${values.join(", ")} })`, span)];
}

/** The body with the client root: on its single top-level element, or a `data-w-wrap` div around it. */
function withRoot(plan: ClientPlan, file: File, body: readonly MarkupNode[], id: string): MarkupNode[] {
  const single = singleElement(body);
  if (single !== null) {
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
      ...rootCaptures(plan, file.span),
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
  // The captures of fetch lines go on the root: its own element when it has one, so it keeps one `data-w-cap`.
  const single = plan.browser ? singleElement(file.body) : null;
  if (single !== null) for (const key of plan.rootCaptures) elementPlan(plan, single).captures.add(key);
  const body = nodes(plan, file.body);
  return { ...file, body: plan.browser ? withRoot(plan, file, body, id) : body };
}
