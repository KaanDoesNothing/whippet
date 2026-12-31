/**
 * Where markup code runs, and what it may do there (decisions 0171 and 0261). Every piece of embedded code in the
 * markup is classified after scope analysis, with the template's own `@let`, `@for` and `@component` names hiding
 * file-level ones, exactly as in the compiled module:
 *
 * - handlers run in the browser. One that only calls an action with server values keeps the milestone 5 form,
 *   whose arguments the server computes; any other becomes a function of the client module;
 * - an attribute, `show`, class toggle, style property or element text that mentions client state, a store or
 *   `pending` runs in the browser too; everything else runs on the server;
 * - control flow, `@let`, `@html`, props and spreads run on the server only, so client state there is WHIP3015,
 *   except that in a component with `@client` an `@if`, `@for` or `@match` on client values becomes a block the
 *   browser renders (decision 0501, `check-block.ts`);
 * - `fetch` lines compute their URL and options in the browser (decision 0500).
 *
 * The walk reports problems and fills a {@link ClientPlan}, which code generation follows.
 */
import type {
  Animate,
  Attribute,
  AttributeNode,
  Binding,
  Code,
  ComponentCall,
  Element,
  EventHandler,
  File,
  MarkupNode,
  Template,
  Text,
  Transition,
} from "../ast";
import { browserPiece, isBrowserCode, type BrowserContext, type Kind } from "../client/browser";
import { addFn, createPlan, elementPlan, textExpression, type ClientPlan } from "../client/plan";
import { checkAnimate, checkDuplicateMotion, checkTransition, motionOnComponent } from "../client/transitions";
import { tagName } from "../codegen/html";
import { splitParams } from "../codegen/scan";
import type { Span } from "../diagnostics";
import { closest } from "../parse/suggest";
import { parseCode, type AstNode } from "../ts";
import { changeMessage, referenceSpan, report, type LiveCheck } from "./check-server";
import { actionCall, bindingPath, pendingCall } from "./markup";
import { planBlock } from "./check-block";
import { callElement, hasForwarded, isCallElement } from "./call";
import { checkFetchOptions } from "../client/fetch";
import { freeReferences, patternNames, type Reference } from "./scope";

/** The scope a piece of markup sees. */
interface Place {
  /** Names the template declares around it: `@let`, `@for` and `@component` parameters. */
  readonly locals: Set<string>;
  /** Inside a live component's own markup, where its actions, state and loads are in scope. */
  readonly live: boolean;
  /** Inside `@component`, which is hoisted out of the component: its client state is not in scope. */
  readonly component: boolean;
}

interface Walk {
  readonly c: LiveCheck;
  readonly plan: ClientPlan;
  /** Matches code that may mention client state, a store or `pending`; a cheap filter before parsing. */
  readonly browserWords: RegExp;
  /** A client binding or `dialog(modal)` was found: browser code without a function. */
  runtime: boolean;
  /** The elements directly inside a keyed `@for`, where `animate:flip` is allowed. */
  readonly keyedItems: Set<Element>;
  /** The component has `@client`, so control flow on client values renders in the browser (decision 0501). */
  readonly client: boolean;
}

function kindOf(c: LiveCheck, place: Place, name: string): Kind | undefined {
  if (place.locals.has(name)) return "local";
  // Browser-safe imports (`toast`, `relativeTime`) exist on both sides, like globals: browser code keeps them as
  // written and the client module imports them (decision 0511).
  return c.names.browser.has(name) ? undefined : c.names.kinds.get(name);
}

function nested(place: Place, names: Iterable<string> = [], live = place.live): Place {
  return { locals: new Set([...place.locals, ...names]), live, component: place.component };
}

function parsed(code: Code, kind: "expression" | "statements"): { tree: AstNode; refs: Reference[] } | null {
  const tree = parseCode(code.code, kind);
  return tree === null ? null : { tree, refs: freeReferences(tree) };
}

// ---------------------------------------------------------------------------------------------------
// Code that runs on the server
// ---------------------------------------------------------------------------------------------------

/** Where server-only code is, for WHIP3015: what runs on the server, and what to do instead. */
interface ServerPlace {
  readonly what: string;
  readonly instead: string;
}

const CONTROL_FLOW: ServerPlace = {
  what: "control flow runs on the server, once per render",
  instead: "Render the element and toggle it in the browser with `show={...}`, which the server renders correctly.",
};

/** A server piece that mentions client state or a store: WHIP3015. Returns true when reported. */
function clientInServer(w: Walk, code: Code, place: Place, refs: readonly Reference[], where: ServerPlace): boolean {
  let found = false;
  for (const ref of refs) {
    const kind = kindOf(w.c, place, ref.name);
    if (kind !== "client" && kind !== "store") continue;
    report(
      w.c,
      "WHIP3015",
      `\`${ref.name}\` is ${kind === "client" ? "client state" : "a store"}, which exists only in the browser, but ${where.what}.`,
      referenceSpan(w.c, code, ref),
      where.instead,
    );
    found = true;
  }
  return found;
}

function reportPending(c: LiveCheck, place: Place, span: Span, where: ServerPlace): void {
  if (place.live) {
    report(
      c,
      "WHIP3015",
      `\`pending()\` changes in the browser while an action runs, but ${where.what}.`,
      span,
      where.instead,
    );
  } else if (c.names.live) {
    report(c, "WHIP3013", "`pending()` is not available inside `@component`: it has no actions.", span);
  } else {
    report(c, "WHIP3013", "`pending()` is only available in live components, which have `@server`.", span);
  }
}

/** Every reference in an expression that runs on the server: client state, `pending` and changes. */
function checkServerCode(w: Walk, code: Code, place: Place, where: ServerPlace = CONTROL_FLOW): void {
  const { c } = w;
  // A cheap filter before parsing; the decision itself is made on the syntax tree.
  if (!/pending|[^=!<>]=(?![=>])|\+\+|--/.test(code.code) && !w.browserWords.test(code.code)) return;
  const found = parsed(code, "expression");
  if (found === null || clientInServer(w, code, place, found.refs, where)) return;
  for (const ref of found.refs) {
    const kind = kindOf(c, place, ref.name);
    if (ref.name === "pending" && (kind === "builtin" || (kind === undefined && !c.names.live))) {
      reportPending(c, place, referenceSpan(c, code, ref), where);
    } else if (ref.write !== null && c.names.live) {
      const message = kind === "local" ? null : changeMessage(ref.name, kind, "in the markup");
      if (message !== null) {
        report(c, "WHIP3009", message, referenceSpan(c, code, ref), "Change it in an `action` instead.");
      }
    }
  }
}

function checkServerTemplate(w: Walk, template: Template, place: Place, where?: ServerPlace): void {
  for (const part of template.parts) if (typeof part !== "string") checkServerCode(w, part, place, where);
}

function checkServerValue(w: Walk, value: Template | Code | null, place: Place, where?: ServerPlace): void {
  if (value === null) return;
  if (value.kind === "Code") checkServerCode(w, value, place, where);
  else checkServerTemplate(w, value, place, where);
}

// ---------------------------------------------------------------------------------------------------
// Code that runs in the browser
// ---------------------------------------------------------------------------------------------------

function browserContext(w: Walk, place: Place, mode: BrowserContext["mode"]): BrowserContext {
  return {
    mode,
    kindOf: (name) => kindOf(w.c, place, name),
    actions: place.live,
    client: !place.component,
    live: w.c.names.live,
    fetches: w.c.names.fetches,
  };
}

/** Rewrites one browser piece, reports its problems and records its captures on `element`. */
function translate(
  w: Walk,
  element: Element,
  code: Code,
  place: Place,
  mode: BrowserContext["mode"],
  found: { tree: AstNode; refs: Reference[] },
): { code: string; awaits: boolean } {
  return translateInto(w, elementPlan(w.plan, element).captures, code, place, mode, found);
}

/** Rewrites one browser piece, reports its problems and adds its captures to `captures`. */
function translateInto(
  w: Walk,
  captures: Set<string>,
  code: Code,
  place: Place,
  mode: BrowserContext["mode"],
  found: { tree: AstNode; refs: Reference[] },
): { code: string; awaits: boolean } {
  const piece = browserPiece(code.code, found.tree, found.refs, browserContext(w, place, mode));
  for (const problem of piece.problems) {
    report(w.c, problem.code, problem.message, referenceSpan(w.c, code, problem), problem.suggestion);
  }
  if (piece.server !== null) w.plan.server.set(code, piece.server);
  for (const key of piece.captures) captures.add(key);
  return { code: piece.code, awaits: piece.awaits };
}

/** The parsed piece when it runs in the browser, or `null` when it runs on the server. */
function browserCode(w: Walk, code: Code, place: Place): { tree: AstNode; refs: Reference[] } | null {
  if (!w.browserWords.test(code.code)) return null;
  const found = parsed(code, "expression");
  return found !== null && isBrowserCode(found.refs, (name) => kindOf(w.c, place, name)) ? found : null;
}

/**
 * A value computed in the browser: a whole expression, or quoted text with interpolations. Returns its function
 * index, or `null` when every part runs on the server.
 */
function browserValue(w: Walk, element: Element, value: Template | Code, place: Place): number | null {
  if (value.kind === "Code") {
    const found = browserCode(w, value, place);
    if (found === null) return null;
    return addFn(w.plan, "value", translate(w, element, value, place, "value", found).code, false);
  }
  const pieces = value.parts.map((part) => (typeof part === "string" ? null : browserCode(w, part, place)));
  if (pieces.every((piece) => piece === null)) return null;
  const parts = value.parts.map((part, i) => {
    if (typeof part === "string") return part;
    const found = pieces[i] ?? parsed(part, "expression");
    return found === null ? "" : translate(w, element, part, place, "value", found);
  });
  return addFn(w.plan, "value", textExpression(w.plan, parts), false);
}

// ---------------------------------------------------------------------------------------------------
// Handlers, bindings and attributes
// ---------------------------------------------------------------------------------------------------

function unknownAction(c: LiveCheck, name: string, span: Span): void {
  const guess = closest(name, [...c.names.actions.keys()]);
  report(
    c,
    "WHIP3012",
    `\`${name}\` is not an action of this component.`,
    span,
    guess === null ? "Declare it with `action` in `@server`." : `Did you mean \`${guess}\`?`,
  );
}

/** Kinds a milestone 5 handler may pass to its action: values the server has while rendering. */
const SERVER_ARGUMENT: ReadonlySet<Kind | undefined> = new Set([
  "local",
  "prop",
  "state",
  "load",
  "import",
  "builtin",
  undefined,
]);

/**
 * A handler that only calls an action, with arguments the server can compute: `edit(user.id)`. It keeps the
 * milestone 5 form (decision 0171): the server captures each argument's value.
 */
function serverCall(c: LiveCheck, handler: EventHandler, place: Place, refs: readonly Reference[]): boolean {
  const call = actionCall(handler.handler);
  if (call === null || !place.live || kindOf(c, place, call.action) !== "action") return false;
  return refs.every(
    (ref) =>
      ref.start === call.start ||
      (ref.name !== "$event" && ref.name !== "pending" && SERVER_ARGUMENT.has(kindOf(c, place, ref.name))),
  );
}

/** What a milestone 5 handler may never do with the values the server computes: change them or call imports. */
function checkServerCall(c: LiveCheck, handler: Code, place: Place, refs: readonly Reference[]): void {
  for (const ref of refs) {
    const kind = kindOf(c, place, ref.name);
    if (kind === "local" && ref.write !== null) {
      report(
        c,
        "WHIP3009",
        `\`${ref.name}\` is a value of the server render: a handler cannot change it.`,
        referenceSpan(c, handler, ref),
      );
      continue;
    }
    const message = ref.write === null || kind === "local" ? null : changeMessage(ref.name, kind, "in a handler");
    if (message !== null) {
      report(
        c,
        "WHIP3009",
        message,
        referenceSpan(c, handler, ref),
        "Handlers run in the browser. Change it in an action and call the action: `on:click={next()}`.",
      );
    }
    if (ref.called && kind === "import") {
      report(
        c,
        "WHIP3010",
        `\`${ref.name}\` is imported, so it exists only on the server; handlers run in the browser.`,
        referenceSpan(c, handler, ref),
        "Call it in an action, and call the action from the handler.",
      );
    }
  }
}

/** Returns `null` for a milestone 5 handler, the function index otherwise, or `undefined` when nothing compiles. */
function checkHandler(w: Walk, element: Element, handler: EventHandler, place: Place): number | null | undefined {
  const { c } = w;
  const found = parsed(handler.handler, "statements");
  if (found === null) return undefined;
  if (serverCall(c, handler, place, found.refs)) {
    checkServerCall(c, handler.handler, place, found.refs);
    return null;
  }
  // One call of an undeclared function that looks like an action's name is most likely a typo.
  const call = actionCall(handler.handler);
  if (call !== null && place.live && kindOf(c, place, call.action) === undefined && !c.names.browser.has(call.action)) {
    if (closest(call.action, [...c.names.actions.keys()]) !== null) {
      unknownAction(c, call.action, referenceSpan(c, handler.handler, call));
      return undefined;
    }
  }
  const piece = translate(w, element, handler.handler, place, "handler", found);
  return addFn(w.plan, "handler", piece.code, piece.awaits);
}

const KIND_NAMES: Readonly<Record<Kind, string>> = {
  local: "a value of the template",
  prop: "a prop",
  import: "an import",
  state: "server state",
  load: "a load",
  action: "an action",
  client: "client state",
  store: "a store",
  builtin: "a built-in",
};

/**
 * Returns true for a binding to client state or a store, which the browser keeps (decision 0270). On a component
 * call (`anyProp`) a binding may name any prop (decision 0671).
 */
function checkBinding(c: LiveCheck, binding: Binding, place: Place, anyProp = false): boolean {
  if (!anyProp && binding.property !== "value" && binding.property !== "checked") {
    report(
      c,
      "WHIP2004",
      `\`bind:${binding.property}\` is not supported.`,
      binding.span,
      "Use `bind:value` or `bind:checked`.",
    );
    return false;
  }
  const path = bindingPath(binding.target);
  if (path === null) {
    report(
      c,
      "WHIP2004",
      `\`bind:${binding.property}\` needs a state name or a dotted path such as \`form.name\`.`,
      binding.target.span,
    );
    return false;
  }
  const root = path[0] ?? "";
  const kind = kindOf(c, place, root);
  if (kind === "store") return true;
  if (kind === "client") {
    if (!place.component) return true;
    report(
      c,
      "WHIP3013",
      `\`${root}\` is client state of the component, which is not in scope inside \`@component\`.`,
      binding.target.span,
    );
    return false;
  }
  const state = kind === "state" && place.live ? c.names.states.get(root) : undefined;
  if (state?.schema !== null && state !== undefined) return false;
  const what = state === undefined ? (kind === undefined ? "not declared" : KIND_NAMES[kind]) : null;
  report(
    c,
    "WHIP3011",
    what === null
      ? `\`${root}\` has no \`t\` schema, so only the server may change it: it cannot be bound.`
      : `\`${root}\` is ${what}: \`bind:\` needs client state, a store, or server state with a \`t\` schema.`,
    binding.target.span,
    `Declare it in \`@client\`, or in \`@server\` with a schema, as in \`state ${root}: t.String() = ""\`; the server validates every value the browser sends.`,
  );
  return false;
}

/** `disabled={pending(save)}`: true when the value is such a call, after checking its argument. */
function checkPendingValue(c: LiveCheck, value: Code, place: Place): boolean {
  const call = pendingCall(value);
  if (call === null || place.locals.has("pending")) return false;
  if (call.invalid) {
    report(c, "WHIP3012", "`pending()` takes the name of one action, or nothing for any action.", value.span);
  } else if (call.action !== null && kindOf(c, place, call.action.name) !== "action") {
    unknownAction(c, call.action.name, referenceSpan(c, value, call.action));
  }
  return true;
}

const CLASS_OR_STYLE: Readonly<Record<string, ServerPlace>> = {
  class: {
    what: "a whole `class` value is written by the server",
    instead: "Toggle each class with `.name={condition}`, which updates in the browser.",
  },
  style: {
    what: "a whole `style` value is written by the server",
    instead: "Set each property with `style:name={value}`, which updates in the browser.",
  },
};

function checkShow(w: Walk, element: Element, attribute: Attribute, place: Place): void {
  if (attribute.value?.kind !== "Code") {
    report(w.c, "WHIP2004", "`show` needs an expression in braces.", attribute.span, "Write `show={open}`.");
    return;
  }
  const fn = browserValue(w, element, attribute.value, place);
  if (fn === null) checkServerCode(w, attribute.value, place);
  elementPlan(w.plan, element).show = { attribute, fn };
}

function checkAttribute(w: Walk, element: Element, attribute: Attribute, place: Place): void {
  const name = attribute.name.toLowerCase();
  if (name === "show") {
    checkShow(w, element, attribute, place);
    return;
  }
  if (name === "modal" && tagName(element.name).toLowerCase() === "dialog") {
    if (attribute.value !== null) {
      report(w.c, "WHIP2004", "`modal` takes no value.", attribute.span, "Write `dialog(modal)`.");
      return;
    }
    elementPlan(w.plan, element).modal = attribute;
    w.runtime = true;
    return;
  }
  const value = attribute.value;
  if (value === null) return;
  if (value.kind === "Code" && place.live && checkPendingValue(w.c, value, place)) return;
  const where = CLASS_OR_STYLE[name];
  if (where !== undefined) {
    checkServerValue(w, value, place, where);
    return;
  }
  const fn = browserValue(w, element, value, place);
  if (fn === null) checkServerValue(w, value, place);
  else elementPlan(w.plan, element).values.set(attribute, fn);
}

/** A class toggle or style property: browser code when it mentions client state. */
function checkToggle(w: Walk, element: Element, node: AttributeNode, value: Template | Code, place: Place): void {
  const fn = browserValue(w, element, value, place);
  if (fn === null) checkServerValue(w, value, place);
  else elementPlan(w.plan, element).values.set(node, fn);
}

const USE_OR_CSS: ServerPlace = {
  what: "a custom transition is chosen by the server",
  instead: "Pick between transitions with options, as in `transition:fly={{ y: big ? 32 : 8 }}`.",
};

/** A transition (decision 0351): options with client values are a function, others the server writes as JSON. */
function checkMotion(w: Walk, element: Element, attribute: Transition | Animate, place: Place): void {
  let code: Code | null;
  if (attribute.kind === "Animate") {
    const options = checkAnimate(w.c, attribute, w.keyedItems.has(element));
    if (options === false) return;
    code = options;
  } else {
    const checked = checkTransition(w.c, attribute);
    if (checked === null) return;
    if (checked.kind === "server") {
      checkServerCode(w, checked.code, place, USE_OR_CSS);
      code = null;
    } else code = checked.kind === "options" ? checked.code : null;
  }
  w.plan.animate = true;
  const fn = code === null ? null : browserValue(w, element, code, place);
  if (code !== null && fn === null) checkServerCode(w, code, place);
  elementPlan(w.plan, element).motion.set(attribute, fn);
}

function checkDuplicateBinding(c: LiveCheck, attributes: readonly AttributeNode[]): void {
  const bound = new Set<string>();
  const named = new Set(
    attributes.flatMap((attribute) => (attribute.kind === "Attribute" ? [attribute.name.toLowerCase()] : [])),
  );
  if (attributes.some((attribute) => attribute.kind === "Attribute" && attribute.name === "show")) named.add("hidden");
  for (const attribute of attributes) {
    if (attribute.kind === "Attribute" && attribute.name === "hidden" && named.has("show")) {
      report(
        c,
        "WHIP3001",
        "`hidden` is already set on this element by `show`.",
        attribute.span,
        "`show` writes `hidden`; remove one of them.",
      );
    }
    if (attribute.kind !== "Binding") continue;
    if (bound.has(attribute.property) || named.has(attribute.property.toLowerCase())) {
      report(
        c,
        "WHIP3001",
        `\`${attribute.property}\` is already set on this element.`,
        attribute.span,
        `\`bind:${attribute.property}\` writes it; remove the other one.`,
      );
    }
    bound.add(attribute.property);
  }
}

const SPREAD: ServerPlace = {
  what: "a spread is applied by the server",
  instead: "Write the attribute itself, as in `aria-expanded={open}`, which updates in the browser.",
};

function checkElementAttributes(w: Walk, element: Element, place: Place): void {
  checkDuplicateBinding(w.c, element.attributes);
  checkDuplicateMotion(w.c, element.attributes);
  // Milestone 5 handlers need no plan; they join it when the element has other browser parts.
  const serverHandlers: EventHandler[] = [];
  for (const attribute of element.attributes) {
    switch (attribute.kind) {
      case "Attribute":
        checkAttribute(w, element, attribute, place);
        break;
      case "Spread":
        checkServerCode(w, attribute.expression, place, SPREAD);
        break;
      case "ClassToggle":
        checkToggle(w, element, attribute, attribute.expression, place);
        break;
      case "StyleProperty":
        checkToggle(w, element, attribute, attribute.value, place);
        break;
      case "EventHandler": {
        const fn = checkHandler(w, element, attribute, place);
        if (fn === null) serverHandlers.push(attribute);
        else if (fn !== undefined) elementPlan(w.plan, element).handlers.set(attribute, fn);
        break;
      }
      case "Binding":
        if (checkBinding(w.c, attribute, place, isCallElement(element))) {
          elementPlan(w.plan, element);
          w.runtime = true;
        }
        break;
      case "Transition":
      case "Animate":
        checkMotion(w, element, attribute, place);
        break;
    }
  }
  const plan = w.plan.elements.get(element);
  if (plan !== undefined) for (const handler of serverHandlers) plan.handlers.set(handler, null);
}

const PROPS: ServerPlace = {
  what: "props are passed on the server, while it renders",
  instead: "Share the value with a store (`store name` in both components), or keep the state in the child.",
};

function checkComponentAttributes(w: Walk, call: ComponentCall, place: Place): void {
  // Handlers and bindings are planned on a stand-in element and passed to the callee (decision 0671).
  if (hasForwarded(call)) checkElementAttributes(w, callElement(call), place);
  for (const attribute of call.attributes) {
    switch (attribute.kind) {
      case "Attribute":
        checkServerValue(w, attribute.value, place, PROPS);
        break;
      case "Spread":
        checkServerCode(w, attribute.expression, place, PROPS);
        break;
      case "ClassToggle":
      case "StyleProperty":
        // Reported by analysis (WHIP2004); the value is not checked twice.
        break;
      case "EventHandler":
      case "Binding":
        break;
      case "Transition":
      case "Animate":
        motionOnComponent(w.c, attribute);
        break;
    }
  }
}

// ---------------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------------

const OWN_ELEMENT =
  "Put the text in its own element, as in `span {count}`: the browser replaces that element's whole text.";

/** Text that uses client state outside an element that holds only text: WHIP3016. */
function checkLooseText(w: Walk, text: Text, place: Place): void {
  for (const part of text.content.parts) {
    if (typeof part === "string") continue;
    const found = browserCode(w, part, place);
    if (found === null) {
      checkServerCode(w, part, place);
      continue;
    }
    report(
      w.c,
      "WHIP3016",
      "Text that uses client state must be the only content of its element.",
      part.span,
      OWN_ELEMENT,
    );
  }
}

/** An element whose content is only text: its text is one browser function when some part uses client state. */
function checkElementText(w: Walk, element: Element, texts: readonly Text[], place: Place): void {
  const codes = texts.flatMap((text) => text.content.parts.filter((part): part is Code => typeof part !== "string"));
  const browser = codes.map((code) => browserCode(w, code, place));
  if (browser.every((found) => found === null)) {
    for (const code of codes) checkServerCode(w, code, place);
    return;
  }
  const literal = texts.flatMap((text) => text.content.parts.filter((part) => typeof part === "string")).join("");
  if (/[<&]/.test(literal)) {
    report(
      w.c,
      "WHIP3016",
      "Text that uses client state cannot also contain HTML: the browser writes it as plain text.",
      element.span,
      OWN_ELEMENT,
    );
    return;
  }
  const parts: (string | { code: string })[] = [];
  let index = 0;
  texts.forEach((text, i) => {
    if (i > 0) parts.push(" ");
    for (const part of text.content.parts) {
      if (typeof part === "string") {
        parts.push(part);
        continue;
      }
      const found = browser[index] ?? parsed(part, "expression");
      index += 1;
      if (found !== null) parts.push(translate(w, element, part, place, "value", found));
    }
  });
  elementPlan(w.plan, element).text = addFn(w.plan, "value", textExpression(w.plan, parts), false);
}

// ---------------------------------------------------------------------------------------------------
// The walk
// ---------------------------------------------------------------------------------------------------

function itemNames(code: Code): string[] {
  const pattern = parseCode(code.code, "pattern");
  return pattern === null ? [] : patternNames(pattern);
}

const LET: ServerPlace = {
  what: "`@let` is computed on the server, once per render",
  instead: "Use the expression where it is needed, in `show={...}`, an attribute or an element's text.",
};

const RAW: ServerPlace = {
  what: "`@html` is written by the server",
  instead: "Render the HTML on the server, and toggle it with `show={...}`.",
};

const CONTENT: ServerPlace = {
  what: "`@children` is rendered by the server",
  instead: "Render the content on the server, and toggle it with `show={...}`.",
};

/** Elements whose content model has no room for a wrapper `div` (decision 0593). */
const RANGE_HOLDERS: ReadonlySet<string> = new Set([
  "ul",
  "ol",
  "menu",
  "dl",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "colgroup",
  "select",
  "optgroup",
  "datalist",
]);

/** `{expr}(...)`: the tag is chosen once, by the server (decision 0673). */
const TAG: ServerPlace = {
  what: "an element's tag is chosen by the server",
  instead: "Render each element in its own branch of `@if`, or pass the tag as a prop.",
};

function checkElement(w: Walk, node: Element, place: Place): void {
  if (node.tag !== undefined) checkServerCode(w, node.tag, place, TAG);
  checkElementAttributes(w, node, place);
  const texts = node.children.filter((child): child is Text => child.kind === "Text");
  if (texts.length > 0 && texts.length === node.children.length) {
    checkElementText(w, node, texts, place);
    return;
  }
  // Element content shares the enclosing scope, as in the compiled module.
  // A client block that is the element's only content is held by the element itself, without a wrapper. Among
  // other children of a list, a table or a `select`, where a `div` is not allowed, it sits between two comments
  // and the element holds its captures (decision 0593). An `@let` there would not exist yet where the element's
  // attributes are written, so such an element keeps the wrapper.
  const shown = node.children.filter((child) => child.kind !== "Let" && child.kind !== "LocalComponent");
  const only = shown.length === 1 ? shown[0] : undefined;
  const range =
    RANGE_HOLDERS.has(tagName(node.name).toLowerCase()) && !node.children.some((child) => child.kind === "Let")
      ? node
      : null;
  for (const child of node.children) {
    if (child === only) checkNode(w, child, place, node);
    else checkNode(w, child, place, null, range);
  }
}

// ---------------------------------------------------------------------------------------------------
// Blocks the browser renders, and fetch lines
// ---------------------------------------------------------------------------------------------------

/** Whether the condition, list or subject of control flow reads client values. */
function readsClient(w: Walk, node: Extract<MarkupNode, { kind: "If" | "For" | "Match" }>, place: Place): boolean {
  const codes: Code[] =
    node.kind === "If"
      ? node.branches.flatMap((branch) => (branch.test === null ? [] : [branch.test]))
      : node.kind === "For"
        ? [node.iterable]
        : [node.subject, ...node.cases.map((matchCase) => matchCase.test)];
  return codes.some((code) => browserCode(w, code, place) !== null);
}

/** Plans control flow on client values as a client-rendered block; returns false when it runs on the server. */
function clientBlock(
  w: Walk,
  node: Extract<MarkupNode, { kind: "If" | "For" | "Match" }>,
  place: Place,
  holder: Element | null,
  range: Element | null,
): boolean {
  if (!w.client || place.component || !readsClient(w, node, place)) return false;
  const block = planBlock(
    {
      c: w.c,
      plan: w.plan,
      kindOf: (name) => kindOf(w.c, place, name),
      live: place.live,
      checkBinding: (binding) => checkBinding(w.c, binding, place),
    },
    node,
    holder ?? range,
    holder === null && range !== null,
  );
  w.plan.blocks.set(node, block);
  return true;
}

/** Each `fetch` line's URL and options become functions of the module; what they capture goes on the root. */
function checkFetches(w: Walk, file: File): void {
  const place: Place = { locals: new Set(), live: w.c.names.live, component: false };
  for (const line of file.client?.fetches ?? []) {
    const url = parsed(line.url, "expression");
    if (url === null) continue;
    const urlFn = addFn(
      w.plan,
      "value",
      translateInto(w, w.plan.rootCaptures, line.url, place, "value", url).code,
      false,
    );
    let options: number | null = null;
    if (line.options !== null && checkFetchOptions(w.c, line.options)) {
      const found = parsed(line.options, "expression");
      if (found !== null) {
        const code = translateInto(w, w.plan.rootCaptures, line.options, place, "value", found).code;
        options = addFn(w.plan, "value", code, false);
      }
    }
    w.plan.fetches.push({ name: line.name, url: urlFn, options });
  }
}

function checkFor(w: Walk, node: Extract<MarkupNode, { kind: "For" }>, place: Place): void {
  const { c } = w;
  checkServerCode(w, node.iterable, place);
  if (c.names.live && node.key === null) {
    const item = node.item.code.trim();
    report(
      c,
      "WHIP3008",
      "A `@for` in a live component needs a key, so updates keep each item's element and its focus.",
      { start: node.span.start, end: node.iterable.span.end },
      `Add a value that is unique per item at the end of the line, as in \`key ${/^[\w$]+$/.test(item) ? item : "item"}.id\`.`,
    );
  }
  const inner = nested(place, [...itemNames(node.item), ...(node.index === null ? [] : [node.index])]);
  if (node.key !== null) {
    checkServerCode(w, node.key, inner);
    for (const child of node.children) if (child.kind === "Element") w.keyedItems.add(child);
  }
  checkNodes(w, node.children, inner);
  if (node.empty !== null) checkNodes(w, node.empty, nested(place));
}

function checkNode(
  w: Walk,
  node: MarkupNode,
  place: Place,
  holder: Element | null = null,
  range: Element | null = null,
): void {
  const { c } = w;
  if (
    (node.kind === "If" || node.kind === "For" || node.kind === "Match") &&
    clientBlock(w, node, place, holder, range)
  ) {
    return;
  }
  switch (node.kind) {
    case "Element":
      checkElement(w, node, place);
      return;
    case "ComponentCall":
      checkComponentAttributes(w, node, place);
      checkNodes(w, node.children, nested(place));
      for (const slot of node.slots) checkNodes(w, slot.children, nested(place));
      return;
    case "Text":
      checkLooseText(w, node, place);
      return;
    case "Markdown":
      checkServerTemplate(w, node.content, place, {
        what: "a `@markdown` block is rendered by the server",
        instead: "Put the value in an element after the block, as in `span {count}`.",
      });
      return;
    case "RawHtml":
      checkServerCode(w, node.expression, place, RAW);
      return;
    case "If":
      for (const branch of node.branches) {
        if (branch.test !== null) checkServerCode(w, branch.test, place);
        checkNodes(w, branch.children, nested(place));
      }
      return;
    case "For":
      checkFor(w, node, place);
      return;
    case "Await":
      // Rendered by the server, maybe after the page's shell went out (decision 0740).
      checkServerCode(w, node.value, place);
      checkNodes(w, node.children, nested(place, node.name === "" ? [] : [node.name]));
      if (node.pending !== null) checkNodes(w, node.pending, nested(place));
      if (node.catch !== null) {
        checkNodes(w, node.catch.children, nested(place, node.catch.error === null ? [] : [node.catch.error]));
      }
      return;
    case "Match":
      checkServerCode(w, node.subject, place);
      for (const matchCase of node.cases) {
        checkServerCode(w, matchCase.test, place);
        checkNodes(w, matchCase.children, nested(place));
      }
      if (node.defaultCase !== null) checkNodes(w, node.defaultCase, nested(place));
      return;
    case "Let":
      checkServerCode(w, node.value, place, LET);
      place.locals.add(node.name);
      return;
    case "LocalComponent": {
      // A local component is hoisted to module scope: it sees its parameters, never the component's own names.
      const split = splitParams(node.params.code);
      const params = "params" in split ? split.params.map((param) => param.name) : [];
      checkNodes(w, node.children, { locals: new Set(params), live: false, component: true });
      return;
    }
    case "Children":
    case "Render":
      // `@children part.content` (decision 0690): the value is read by the server, like `@html`'s.
      if (node.kind === "Children" && node.expression !== undefined) {
        checkServerCode(w, node.expression, place, CONTENT);
      }
      if (place.live) {
        const what = node.kind === "Children" ? "@children" : `@render ${node.name}`;
        report(
          c,
          "WHIP3013",
          `\`${what}\` is not available in a live component: an action re-renders it without its caller's content.`,
          node.span,
          "Pass the data as props, or render the content next to the live component.",
        );
      }
      return;
    case "Doctype":
    case "WhippetHead":
      return;
  }
}

function checkNodes(w: Walk, nodes: readonly MarkupNode[], place: Place): void {
  for (const node of nodes) checkNode(w, node, place);
}

/** A pattern matching code that may mention client state, a store or `pending`, before it is parsed. */
function browserWords(c: LiveCheck): RegExp {
  const names = ["pending"];
  for (const [name, kind] of c.names.kinds) if (kind === "client" || kind === "store") names.push(name);
  return new RegExp(`(?<![\\w$])(?:${names.map((name) => name.replace(/\$/g, "\\$")).join("|")})(?![\\w$])`);
}

/**
 * Checks a file's markup for the rules of where code runs, and returns the plan of its browser code.
 *
 * @example
 * ```ts
 * const plan = checkMarkup({ source, names: fileNames(file), diagnostics: [] }, file);
 * plan.fns; // the client module's functions
 * ```
 */
export function checkMarkup(c: LiveCheck, file: File): ClientPlan {
  const w: Walk = {
    c,
    plan: createPlan(),
    browserWords: browserWords(c),
    runtime: false,
    keyedItems: new Set(),
    client: file.client !== null,
  };
  checkFetches(w, file);
  checkNodes(w, file.body, { locals: new Set(), live: c.names.live, component: false });
  w.plan.browser = file.client !== null || w.plan.fns.length > 0 || w.runtime;
  return w.plan;
}
