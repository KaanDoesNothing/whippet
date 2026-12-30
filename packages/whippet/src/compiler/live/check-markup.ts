/**
 * Checks of markup that depend on where code runs (decision 0171). Handlers run in the browser: in a live
 * component one may call one of its actions with arguments the server captures; changing server state there is
 * WHIP3009 and calling an imported function WHIP3010; anything more is milestone 6 (WHIP9001). `bind:` needs
 * server state with a `t` schema (WHIP3011). `pending()` is a whole attribute value. `@for` needs a key.
 *
 * Names are classified after scope analysis, with the template's own `@let`, `@for` and `@component` names
 * hiding file-level ones, exactly as in the compiled module.
 */
import type { AttributeNode, Binding, Code, EventHandler, MarkupNode, Template } from "../ast";
import { splitParams } from "../codegen/scan";
import type { Span } from "../diagnostics";
import { closest } from "../parse/suggest";
import { parseCode } from "../ts";
import { changeMessage, referenceSpan, report, type LiveCheck } from "./check-server";
import { actionCall, bindingPath, pendingCall } from "./markup";
import type { NameKind } from "./names";
import { freeReferences, patternNames, type Reference } from "./scope";

/** The scope a piece of markup sees. */
interface Place {
  /** Names the template declares around it: `@let`, `@for` and `@component` parameters. */
  readonly locals: Set<string>;
  /** Inside a live component's own markup, where its actions, state and loads are in scope. */
  readonly live: boolean;
}

type Kind = NameKind | "local";

function kindOf(c: LiveCheck, place: Place, name: string): Kind | undefined {
  return place.locals.has(name) ? "local" : c.names.kinds.get(name);
}

function nested(place: Place, names: Iterable<string> = [], live = place.live): Place {
  return { locals: new Set([...place.locals, ...names]), live };
}

function notYet(c: LiveCheck, what: string, span: Span, suggestion?: string): void {
  report(c, "WHIP9001", `${what} available in milestone 6.`, span, suggestion);
}

const WHOLE_PENDING = "Use it as a whole attribute value, as in `disabled={pending(save)}`.";

function reportPending(c: LiveCheck, place: Place, span: Span): void {
  if (place.live) {
    notYet(c, "`pending()` combined with other code is", span, WHOLE_PENDING);
  } else if (c.names.live) {
    report(c, "WHIP3013", "`pending()` is not available inside `@component`: it has no actions.", span);
  } else {
    report(c, "WHIP3013", "`pending()` is only available in live components, which have `@server`.", span);
  }
}

/** Every reference in an expression that runs on the server: `pending` and changes to server values. */
function checkExpression(c: LiveCheck, code: Code, place: Place): void {
  // A cheap filter before parsing; the decision itself is made on the syntax tree.
  if (!/pending|[^=!<>]=(?![=>])|\+\+|--/.test(code.code)) return;
  const node = parseCode(code.code, "expression");
  if (node === null) return;
  for (const ref of freeReferences(node)) {
    const kind = kindOf(c, place, ref.name);
    if (ref.name === "pending" && (kind === "builtin" || (kind === undefined && !c.names.live))) {
      reportPending(c, place, referenceSpan(c, code, ref));
    } else if (ref.write !== null && c.names.live) {
      const message = kind === "local" ? null : changeMessage(ref.name, kind, "in the markup");
      if (message !== null) {
        report(c, "WHIP3009", message, referenceSpan(c, code, ref), "Change it in an `action` instead.");
      }
    }
  }
}

function checkTemplate(c: LiveCheck, template: Template, place: Place): void {
  for (const part of template.parts) if (typeof part !== "string") checkExpression(c, part, place);
}

function checkValue(c: LiveCheck, value: Template | Code | null, place: Place): void {
  if (value === null) return;
  if (value.kind === "Code") checkExpression(c, value, place);
  else checkTemplate(c, value, place);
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

const SHAPE = "Handlers that do more than call one action of this component are";

/** Reports what a handler may never do: change server values or call imported functions. */
function forbidden(c: LiveCheck, handler: Code, place: Place, refs: readonly Reference[]): boolean {
  let found = false;
  for (const ref of refs) {
    const kind = kindOf(c, place, ref.name);
    if (kind === "local" && ref.write !== null) {
      report(
        c,
        "WHIP3009",
        `\`${ref.name}\` is a value of the server render: a handler cannot change it.`,
        referenceSpan(c, handler, ref),
      );
      found = true;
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
      found = true;
    }
    if (ref.called && kind === "import") {
      report(
        c,
        "WHIP3010",
        `\`${ref.name}\` is imported, so it exists only on the server; handlers run in the browser.`,
        referenceSpan(c, handler, ref),
        "Call it in an action, and call the action from the handler.",
      );
      found = true;
    }
  }
  return found;
}

function checkHandler(c: LiveCheck, handler: EventHandler, place: Place, element: boolean): void {
  if (!element) {
    notYet(c, "Event handlers on components are", handler.span);
    return;
  }
  if (!c.names.live) {
    notYet(c, "Event handlers outside live components are", handler.span);
    return;
  }
  if (!place.live) {
    notYet(c, "Event handlers inside `@component` are", handler.span);
    return;
  }
  const block = parseCode(handler.handler.code, "statements");
  if (block === null) return;
  const refs = freeReferences(block);
  if (forbidden(c, handler.handler, place, refs) || browserOnly(c, handler.handler, place, refs)) return;
  const call = actionCall(handler.handler);
  const kind = call === null ? undefined : kindOf(c, place, call.action);
  if (call === null || (kind !== "action" && kind !== undefined)) {
    {
      notYet(c, SHAPE, handler.handler.span, "Until then, move the work into an action and call it.");
      return;
    }
  }
  if (kind === undefined) {
    if (closest(call.action, [...c.names.actions.keys()]) === null) {
      {
        notYet(c, SHAPE, handler.handler.span, "Until then, move the work into an action and call it.");
        return;
      }
    }
    {
      unknownAction(c, call.action, referenceSpan(c, handler.handler, call));
      return;
    }
  }
}

/** Reports `$event` and client state in a handler, which need the browser runtime of milestone 6. */
function browserOnly(c: LiveCheck, handler: Code, place: Place, refs: readonly Reference[]): boolean {
  let found = false;
  for (const ref of refs) {
    if (ref.name === "$event") notYet(c, "`$event` in handlers is", referenceSpan(c, handler, ref));
    else if (kindOf(c, place, ref.name) === "client") {
      notYet(c, "Client state in handlers is", referenceSpan(c, handler, ref));
    } else continue;
    found = true;
  }
  return found;
}

const KIND_NAMES: Readonly<Record<Kind, string>> = {
  local: "a value of the template",
  prop: "a prop",
  import: "an import",
  state: "server state",
  load: "a load",
  action: "an action",
  client: "client state",
  builtin: "a built-in",
};

function checkBinding(c: LiveCheck, binding: Binding, place: Place, element: boolean): void {
  if (!element) {
    notYet(c, "Bindings on components are", binding.span);
    return;
  }
  if (binding.property !== "value" && binding.property !== "checked") {
    report(
      c,
      "WHIP2004",
      `\`bind:${binding.property}\` is not supported.`,
      binding.span,
      "Use `bind:value` or `bind:checked`.",
    );
    return;
  }
  if (!c.names.live || !place.live) {
    notYet(c, "Bindings to client state are", binding.span);
    return;
  }
  const path = bindingPath(binding.target);
  if (path === null) {
    report(
      c,
      "WHIP2004",
      `\`bind:${binding.property}\` needs a state name or a dotted path such as \`form.name\`.`,
      binding.target.span,
    );
    return;
  }
  const root = path[0] ?? "";
  const kind = kindOf(c, place, root);
  if (kind === "client") {
    notYet(c, "Bindings to client state are", binding.target.span);
    return;
  }
  const state = kind === "state" ? c.names.states.get(root) : undefined;
  if (state?.schema !== null && state !== undefined) return;
  const what = state === undefined ? (kind === undefined ? "not declared" : KIND_NAMES[kind]) : null;
  report(
    c,
    "WHIP3011",
    what === null
      ? `\`${root}\` has no \`t\` schema, so only the server may change it: it cannot be bound.`
      : `\`${root}\` is ${what}: \`bind:\` needs server state with a \`t\` schema.`,
    binding.target.span,
    `Declare it in \`@server\` with a schema, as in \`state ${root}: t.String() = ""\`; the server validates every value the browser sends.`,
  );
}

function checkAttributes(c: LiveCheck, attributes: readonly AttributeNode[], place: Place, element: boolean): void {
  const bound = new Set<string>();
  const named = new Set(
    attributes.flatMap((attribute) => (attribute.kind === "Attribute" ? [attribute.name.toLowerCase()] : [])),
  );
  for (const attribute of attributes) {
    switch (attribute.kind) {
      case "Attribute":
        if (attribute.value?.kind === "Code" && element && place.live && checkPendingValue(c, attribute.value, place)) {
          break;
        }
        checkValue(c, attribute.value, place);
        break;
      case "Spread":
      case "ClassToggle":
        checkExpression(c, attribute.expression, place);
        break;
      case "StyleProperty":
        checkValue(c, attribute.value, place);
        break;
      case "EventHandler":
        checkHandler(c, attribute, place, element);
        break;
      case "Binding":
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
        checkBinding(c, attribute, place, element);
        break;
    }
  }
}

function itemNames(code: Code): string[] {
  const pattern = parseCode(code.code, "pattern");
  return pattern === null ? [] : patternNames(pattern);
}

function checkNode(c: LiveCheck, node: MarkupNode, place: Place): void {
  switch (node.kind) {
    case "Element":
      checkAttributes(c, node.attributes, place, true);
      // Element content shares the enclosing scope, as in the compiled module.
      checkNodes(c, node.children, place);
      return;
    case "ComponentCall":
      checkAttributes(c, node.attributes, place, false);
      checkNodes(c, node.children, nested(place));
      for (const slot of node.slots) checkNodes(c, slot.children, nested(place));
      return;
    case "Text":
    case "Markdown":
      checkTemplate(c, node.content, place);
      return;
    case "RawHtml":
      checkExpression(c, node.expression, place);
      return;
    case "If":
      for (const branch of node.branches) {
        if (branch.test !== null) checkExpression(c, branch.test, place);
        checkNodes(c, branch.children, nested(place));
      }
      return;
    case "For": {
      checkExpression(c, node.iterable, place);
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
      if (node.key !== null) checkExpression(c, node.key, inner);
      checkNodes(c, node.children, inner);
      if (node.empty !== null) checkNodes(c, node.empty, nested(place));
      return;
    }
    case "Match":
      checkExpression(c, node.subject, place);
      for (const matchCase of node.cases) {
        checkExpression(c, matchCase.test, place);
        checkNodes(c, matchCase.children, nested(place));
      }
      if (node.defaultCase !== null) checkNodes(c, node.defaultCase, nested(place));
      return;
    case "Let":
      checkExpression(c, node.value, place);
      place.locals.add(node.name);
      return;
    case "LocalComponent": {
      // A local component is hoisted to module scope: it sees its parameters, never the live component's names.
      const split = splitParams(node.params.code);
      const params = "params" in split ? split.params.map((param) => param.name) : [];
      checkNodes(c, node.children, { locals: new Set(params), live: false });
      return;
    }
    case "Children":
    case "Render":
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

function checkNodes(c: LiveCheck, nodes: readonly MarkupNode[], place: Place): void {
  for (const node of nodes) checkNode(c, node, place);
}

/**
 * Checks a file's markup for the rules of where code runs.
 *
 * @example
 * ```ts
 * checkMarkup({ source, names: fileNames(file), diagnostics: [] }, file.body);
 * ```
 */
export function checkMarkup(c: LiveCheck, body: readonly MarkupNode[]): void {
  checkNodes(c, body, { locals: new Set(), live: c.names.live });
}
