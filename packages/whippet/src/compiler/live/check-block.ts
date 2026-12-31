/**
 * Client-rendered blocks (decision 0501). Inside a component with `@client`, an `@if`, `@for` or `@match` whose
 * condition, list or subject reads client state, a store or a fetch result runs in the browser: the whole block
 * becomes one render function of the client module, which writes HTML with the server's escaping and value rules,
 * and the runtime morphs it into place whenever what it read changes. The server still renders it first, with
 * the initial client values, so nothing flashes.
 *
 * Every piece of code in the block is rewritten for the client scope once, here:
 *
 * - names the block declares (`@for` items and indexes, `@let`) stay plain variables of the render function;
 * - client state, stores and fetch results read the scope (`$$s.state.posts`);
 * - server values from outside the block are captured on the element that holds it (`data-w-cap`), exactly as
 *   other browser code captures them;
 * - handlers become functions of the module; the block's own values they read are captured per element while the
 *   block renders, so each item's button knows its item.
 *
 * Components, `@html`, `@markdown`, `@children` and `@render` cannot run in the browser: WHIP3026.
 */
import type { Attribute, AttributeNode, Code, Element, MarkupNode } from "../ast";
import { browserPiece, type BrowserContext, type Kind } from "../client/browser";
import { applyNodes } from "../client/apply";
import { addFn, createPlan, elementPlan, type BlockPlan, type ClientPlan } from "../client/plan";
import { checkAnimate, checkTransition } from "../client/transitions";
import { tagName } from "../codegen/html";
import { parseCode } from "../ts";
import { referenceSpan, report, type LiveCheck } from "./check-server";
import { freeReferences, patternNames } from "./scope";

/** What the markup walk lends a block. */
export interface BlockContext {
  readonly c: LiveCheck;
  /** The component's plan: the block's functions are added to it. */
  readonly plan: ClientPlan;
  /** The kind of a name where the block stands (outside it). */
  readonly kindOf: (name: string) => Kind | undefined;
  /** The block is in the markup of a live component, where its actions can be called. */
  readonly live: boolean;
  /** Checks a `bind:` and returns true for a binding to client state or a store. */
  readonly checkBinding: (binding: Extract<AttributeNode, { kind: "Binding" }>) => boolean;
}

interface Walk {
  readonly bc: BlockContext;
  /** Element plans and browser translations of the block's pieces. */
  readonly browser: ClientPlan;
  /** What the server evaluates differently for its first render (`pending()` is `false`). */
  readonly server: Map<Code, string>;
  /** Server values from outside the block, captured on the element that holds it. */
  readonly outer: Set<string>;
}

const NOT_IN_BLOCK: Partial<Record<MarkupNode["kind"], string>> = {
  ComponentCall: "a component",
  RawHtml: "`@html`",
  Markdown: "a `@markdown` block",
  Children: "`@children`",
  Render: "`@render`",
  LocalComponent: "`@component`",
  Await: "`@await`",
};

function rootName(path: string): string {
  return /^[\w$]+/.exec(path)?.[0] ?? path;
}

/** Rewrites one piece for the browser and records its captures. Returns `false` when it does not parse. */
function piece(
  w: Walk,
  code: Code,
  locals: ReadonlySet<string>,
  mode: BrowserContext["mode"],
  element: Element | null,
): { code: string; awaits: boolean } | null {
  const tree = parseCode(code.code, mode === "handler" ? "statements" : "expression");
  if (tree === null) return null;
  const { bc } = w;
  const cx: BrowserContext = {
    mode,
    // The block's own names are variables of the render function; a handler runs later, so it captures them.
    kindOf: (name) => (locals.has(name) ? (mode === "handler" ? "local" : undefined) : bc.kindOf(name)),
    actions: bc.live,
    client: true,
    live: bc.c.names.live,
    fetches: bc.c.names.fetches,
  };
  const result = browserPiece(code.code, tree, freeReferences(tree), cx);
  for (const problem of result.problems) {
    report(bc.c, problem.code, problem.message, referenceSpan(bc.c, code, problem), problem.suggestion);
  }
  for (const key of result.captures) {
    if (element !== null && locals.has(rootName(key))) elementPlan(w.browser, element).captures.add(key);
    else w.outer.add(key);
  }
  if (mode === "value") {
    w.browser.server.set(code, result.code);
    if (result.server !== null) w.server.set(code, result.server);
  }
  return { code: result.code, awaits: result.awaits };
}

function template(w: Walk, parts: readonly (string | Code)[], locals: ReadonlySet<string>): void {
  for (const part of parts) if (typeof part !== "string") piece(w, part, locals, "value", null);
}

function value(w: Walk, node: Attribute["value"], locals: ReadonlySet<string>): void {
  if (node === null) return;
  if (node.kind === "Code") piece(w, node, locals, "value", null);
  else template(w, node.parts, locals);
}

function attributes(w: Walk, element: Element, locals: ReadonlySet<string>): void {
  const ep = elementPlan(w.browser, element);
  for (const attribute of element.attributes) {
    switch (attribute.kind) {
      case "Attribute":
        if (attribute.name === "show" && attribute.value?.kind === "Code") {
          ep.show = { attribute, fn: null };
        } else if (attribute.name === "modal" && tagName(element.name).toLowerCase() === "dialog") {
          ep.modal = attribute;
          break;
        }
        value(w, attribute.value, locals);
        break;
      case "Spread":
        piece(w, attribute.expression, locals, "value", null);
        break;
      case "ClassToggle":
        piece(w, attribute.expression, locals, "value", null);
        break;
      case "StyleProperty":
        value(w, attribute.value, locals);
        break;
      case "EventHandler": {
        const found = piece(w, attribute.handler, locals, "handler", element);
        if (found !== null) ep.handlers.set(attribute, addFn(w.bc.plan, "handler", found.code, found.awaits));
        break;
      }
      case "Binding":
        if (w.bc.checkBinding(attribute)) piece(w, attribute.target, locals, "value", null);
        break;
      case "Transition": {
        const checked = checkTransition(w.bc.c, attribute);
        if (checked === null) break;
        w.bc.plan.animate = true;
        if (checked.kind !== "css" && checked.code !== null) piece(w, checked.code, locals, "value", null);
        ep.motion.set(attribute, null);
        break;
      }
      case "Animate": {
        // Inside the block every keyed item is morphed by the same function, so `animate:flip` needs only a key.
        const options = checkAnimate(w.bc.c, attribute, true);
        if (options === false) break;
        w.bc.plan.animate = true;
        if (options !== null) piece(w, options, locals, "value", null);
        ep.motion.set(attribute, null);
        break;
      }
    }
  }
}

function names(code: Code): string[] {
  const pattern = parseCode(code.code, "pattern");
  return pattern === null ? [] : patternNames(pattern);
}

/** A keyed `@for` writes its key on each item's element, so the morph moves items instead of rewriting them. */
function keyed(element: Element, key: Code): Element {
  const attribute: Attribute = { kind: "Attribute", name: "data-w-key", value: key, span: key.span };
  return { ...element, attributes: [...element.attributes, attribute] };
}

function walkNodes(w: Walk, list: readonly MarkupNode[], outer: ReadonlySet<string>): MarkupNode[] {
  // `@let` adds a name for the siblings after it, as in the compiled module.
  const locals = new Set(outer);
  return list.map((node) => walkNode(w, node, locals));
}

function walkNode(w: Walk, node: MarkupNode, locals: Set<string>): MarkupNode {
  const refused = NOT_IN_BLOCK[node.kind];
  if (refused !== undefined) {
    report(
      w.bc.c,
      "WHIP3026",
      `${refused[0]?.toUpperCase() ?? ""}${refused.slice(1)} cannot be rendered in the browser, but this block is, because it reads client values.`,
      node.span,
      "Keep the client block to plain elements and text, and put the component or HTML next to it, toggled with `show={...}`.",
    );
    return node;
  }
  switch (node.kind) {
    case "Element": {
      // Plans are keyed by the element the copies are made from, which is this new one.
      const next = { ...node, children: walkNodes(w, node.children, locals) };
      // `{expr}(attrs)`: the tag is browser code like any attribute value (decisions 0673 and 0683).
      if (next.tag !== undefined) piece(w, next.tag, locals, "value", null);
      attributes(w, next, locals);
      return next;
    }
    case "Text":
      template(w, node.content.parts, locals);
      return node;
    case "If":
      return {
        ...node,
        branches: node.branches.map((branch) => {
          if (branch.test !== null) piece(w, branch.test, locals, "value", null);
          return { ...branch, children: walkNodes(w, branch.children, locals) };
        }),
      };
    case "For": {
      piece(w, node.iterable, locals, "value", null);
      if (w.bc.c.names.live && node.key === null) {
        report(
          w.bc.c,
          "WHIP3008",
          "A `@for` in a live component needs a key, so updates keep each item's element and its focus.",
          { start: node.span.start, end: node.iterable.span.end },
          "Add a value that is unique per item at the end of the line, as in `key item.id`.",
        );
      }
      const inner = new Set([...locals, ...names(node.item), ...(node.index === null ? [] : [node.index])]);
      const key = node.key;
      if (key !== null) piece(w, key, inner, "value", null);
      const children =
        key === null ? node.children : node.children.map((n) => (n.kind === "Element" ? keyed(n, key) : n));
      return {
        ...node,
        children: walkNodes(w, children, inner),
        empty: node.empty === null ? null : walkNodes(w, node.empty, locals),
      };
    }
    case "Match":
      piece(w, node.subject, locals, "value", null);
      return {
        ...node,
        cases: node.cases.map((matchCase) => {
          piece(w, matchCase.test, locals, "value", null);
          return { ...matchCase, children: walkNodes(w, matchCase.children, locals) };
        }),
        defaultCase: node.defaultCase === null ? null : walkNodes(w, node.defaultCase, locals),
      };
    case "Let":
      piece(w, node.value, locals, "value", null);
      locals.add(node.name);
      return node;
    default:
      return node;
  }
}

/**
 * Plans one client-rendered block: its render function's index, its browser and server copies, and the server
 * values it captures. `holder` is the element whose only content the block is; otherwise the block gets a wrapper
 * `div` (styled `display: contents`). With `range`, `holder` is a list, table or `select` the block shares with
 * other children: the block sits between two comments in it, and the holder keeps its captures (decision 0593).
 *
 * @example
 * ```ts
 * const block = planBlock(context, ifNode, ul);
 * plan.blocks.set(ifNode, block);
 * ```
 */
export function planBlock(bc: BlockContext, node: MarkupNode, holder: Element | null, range = false): BlockPlan {
  const browser = createPlan();
  const w: Walk = { bc, browser, server: new Map(), outer: new Set() };
  const [walked = node] = walkNodes(w, [node], new Set());
  // The block's elements share one set of element plans; only the code that fills them differs.
  const serverPlan: ClientPlan = { ...browser, server: w.server };
  const fn = bc.plan.fns.length;
  // Code generation writes the render function from `browser`; the entry keeps its index.
  bc.plan.fns.push("");
  const owner: Element = holder ?? {
    kind: "Element",
    name: "div",
    nameSpan: node.span,
    classes: [],
    id: null,
    attributes: [{ kind: "Attribute", name: "data-w-wrap", value: null, span: node.span }],
    children: [],
    span: node.span,
  };
  const target = elementPlan(bc.plan, owner);
  if (range && holder !== null) target.ranges.push(fn);
  else target.block = fn;
  for (const key of w.outer) target.captures.add(key);
  const [browserNode = walked] = applyNodes(browser, [walked]);
  const [serverNode = walked] = applyNodes(serverPlan, [walked]);
  return {
    fn,
    browser: browserNode,
    server: serverNode,
    wrapper: holder === null ? owner : null,
    range: range && holder !== null,
  };
}
