/**
 * Shadow statements for markup. Every embedded expression becomes a statement in the same scope it has in
 * the compiled module: `@let` is a `const`, `@for` a `for...of`, `@if` an `if`, `@match` a `switch`, and the
 * content passed to a component is a nested block, like the closure the compiler generates.
 */
import type {
  AttributeNode,
  Binding,
  Code,
  ComponentCall,
  EventHandler,
  Await,
  For,
  Let,
  LocalComponent,
  Match,
  MarkupNode,
  Slot,
  Template,
  Transition,
} from "../ast";
import {
  emit,
  emitCode,
  emitExpression,
  emitMapped,
  emitName,
  emitSource,
  fresh,
  type Emitter,
  type MappingRole,
} from "./emitter";

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
// A plain reference such as `status` or `order.status`. Narrowing in `case` branches needs the subject
// itself in the `switch`; anything else is stored in a temporary first.
const REFERENCE = /^[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*$/;

function emitParts(e: Emitter, template: Template): void {
  for (const part of template.parts) {
    if (typeof part === "string") continue;
    emitExpression(e, part);
    emit(e, ";\n");
  }
}

function emitStatement(e: Emitter, code: Code): void {
  emitExpression(e, code);
  emit(e, ";\n");
}

function emitElementAttribute(e: Emitter, attribute: AttributeNode, tag?: string): void {
  switch (attribute.kind) {
    case "Attribute":
      if (attribute.value === null) return;
      if (attribute.value.kind === "Code") emitStatement(e, attribute.value);
      else emitParts(e, attribute.value);
      return;
    case "Spread":
      emitStatement(e, attribute.expression);
      return;
    case "ClassToggle":
      emitStatement(e, attribute.expression);
      return;
    case "StyleProperty":
      if (attribute.value.kind === "Code") emitStatement(e, attribute.value);
      else emitParts(e, attribute.value);
      return;
    case "EventHandler":
      // Handlers run in the browser with `$event`, typed by the event's name (decision 0262).
      emit(e, attribute.modifiers.includes("window") ? "$$onWindow(" : "$$on(");
      emit(e, `${JSON.stringify(attribute.event)}, async ($event) => {\n`);
      emitCode(e, attribute.handler);
      // The element the handler is written on, so `$event.currentTarget.value` of a select type-checks.
      emit(
        e,
        tag === undefined || attribute.modifiers.includes("window") ? "\n});\n" : `\n}, ${JSON.stringify(tag)});\n`,
      );
      return;
    case "Binding":
      // A bound value must be one the browser can show: text or a number, or a boolean.
      if (attribute.property === "value" || attribute.property === "checked") {
        emit(e, attribute.property === "value" ? "$$bindValue(" : "$$bindChecked(");
        emitExpression(e, attribute.target);
        emit(e, ");\n");
      } else emitStatement(e, attribute.target);
      return;
    case "Transition":
      emitTransition(e, attribute);
      return;
    case "Animate":
      // Analysis reports any other name; only flip's options have a type.
      if (attribute.options === null || attribute.name !== "flip") return;
      emit(e, "$$flip(");
      emitExpression(e, attribute.options, OPTIONS);
      emit(e, ");\n");
      return;
  }
}

/** Unknown option names are reported by analysis (WHIP3019); the type checker checks the values. */
const OPTIONS: MappingRole = { kind: "options" };

/** Built-in transitions whose options the shadow types; analysis reports any other name (WHIP3017). */
const TYPED_TRANSITIONS: ReadonlySet<string> = new Set(["fade", "slide", "scale", "fly", "blur"]);

/**
 * `transition:fly={{ y: 16 }}` checks the options against the built-in's type; `transition:use={swing}` checks that
 * the value is a `defineTransition` result (WHIP5006, decision 0350).
 */
function emitTransition(e: Emitter, attribute: Transition): void {
  const value = attribute.value;
  if (value?.kind !== "Code") return;
  if (attribute.name === "use") {
    emit(e, "$$transitionUse(");
    emitExpression(e, value, { kind: "transition", name: value.code.trim() });
    emit(e, ");\n");
  } else if (TYPED_TRANSITIONS.has(attribute.name)) {
    emit(e, `$$transition(${JSON.stringify(attribute.name)}, `);
    emitExpression(e, value, OPTIONS);
    emit(e, ");\n");
  }
}

/**
 * Whether any element of `nodes` has a transition or `animate:`, so the shadow declares their types.
 *
 * @example
 * ```ts
 * if (usesMotion(file.body)) emit(e, TRANSITION_PRELUDE);
 * ```
 */
export function usesMotion(nodes: readonly MarkupNode[]): boolean {
  return nodes.some((node) => {
    switch (node.kind) {
      case "Element":
        return (
          node.attributes.some((attribute) => attribute.kind === "Transition" || attribute.kind === "Animate") ||
          usesMotion(node.children)
        );
      case "ComponentCall":
        return usesMotion(node.children) || node.slots.some((slot) => usesMotion(slot.children));
      case "If":
        return node.branches.some((branch) => usesMotion(branch.children));
      case "For":
        return usesMotion(node.children) || usesMotion(node.empty ?? []);
      case "Await":
        return [node.children, node.pending ?? [], node.catch?.children ?? []].some(usesMotion);
      case "Match":
        return node.cases.some((arm) => usesMotion(arm.children)) || usesMotion(node.defaultCase ?? []);
      case "LocalComponent":
        return usesMotion(node.children);
      default:
        return false;
    }
  });
}

/** Offset of the attribute name: `{title}` shorthand starts with a brace. */
function nameOffset(e: Emitter, span: { readonly start: { readonly offset: number } }): number {
  return e.source[span.start.offset] === "{" ? span.start.offset + 1 : span.start.offset;
}

function emitPropKey(e: Emitter, name: string, at: number, role: MappingRole): void {
  const key = IDENTIFIER.test(name) && name !== "__proto__" ? name : JSON.stringify(name);
  emitMapped(e, key, at, at + name.length, role);
}

/** A prop value: bare means `true`, quoted text is a string, interpolated text a string concatenation. */
function emitPropValue(e: Emitter, value: Template | Code | null, attributeStart: number, attributeEnd: number): void {
  if (value === null) {
    emitMapped(e, "true", attributeStart, attributeEnd);
    return;
  }
  if (value.kind === "Code") {
    emitExpression(e, value);
    return;
  }
  if (value.parts.every((part) => typeof part === "string")) {
    // A literal keeps its literal type, so `status="paid"` matches a union of statuses.
    emitMapped(e, JSON.stringify(value.parts.join("")), value.span.start.offset, value.span.end.offset);
    return;
  }
  emit(e, '(""');
  for (const part of value.parts) {
    emit(e, " + ");
    if (typeof part === "string") {
      emit(e, JSON.stringify(part));
    } else {
      emit(e, "$$str(");
      emitCode(e, part);
      emit(e, "\n)");
    }
  }
  emit(e, ")");
}

/** Attributes of a call that become keys of its props object. */
const PROP_KINDS: ReadonlySet<AttributeNode["kind"]> = new Set(["Attribute", "Spread", "EventHandler", "Binding"]);

/**
 * `on:name={...}` on a call (decision 0671): the key `"on:name"`, so a component that neither declares the event nor
 * takes other attributes reports it at the attribute; `$event` is the declared `CustomEvent` or the DOM's event.
 */
function emitCallHandler(e: Emitter, call: ComponentCall, handler: EventHandler): void {
  const role = { kind: "props", component: call.name } as const;
  emit(e, "\n");
  emitPropKey(e, `on:${handler.event}`, handler.span.start.offset, role);
  emit(e, ": $$onCall(");
  emitSource(e, call.nameSpan.start.offset, call.nameSpan.end.offset);
  emit(e, `, ${JSON.stringify(handler.event)}, async ($event) => {\n`);
  emitCode(e, handler.handler);
  emit(e, "\n}),");
}

/**
 * `bind:prop={target}` on a call (decision 0671): the prop gets the target's value.
 */
function emitCallBinding(e: Emitter, call: ComponentCall, binding: Binding): void {
  const role = { kind: "props", component: call.name } as const;
  emit(e, "\n");
  emitPropKey(e, binding.property, binding.span.start.offset + "bind:".length, role);
  emit(e, ": ");
  emitExpression(e, binding.target);
  emit(e, ",");
}

/**
 * The other half of `bind:prop` on a call: the `propchange` event's detail must fit the target. A statement of its
 * own, so the call may also listen to `on:propchange`.
 */
function emitBindingEvent(e: Emitter, call: ComponentCall, binding: Binding): void {
  emit(e, "$$bindCall(");
  emitSource(e, call.nameSpan.start.offset, call.nameSpan.end.offset);
  emit(e, `, ${JSON.stringify(`${binding.property}change`)}, ($value) => $$assign(`);
  emitExpression(e, binding.target);
  emit(e, ", $value));\n");
}

/**
 * `Name(a="x" b={y})` becomes `$$props(Name, { a: "x", b: (y) });`. The braces map to the component name, so
 * a missing prop is reported there, and each key maps to its attribute name, so an unknown prop is reported
 * at the misspelled name.
 */
function emitComponentCall(e: Emitter, call: ComponentCall): void {
  const name = { start: call.nameSpan.start.offset, end: call.nameSpan.end.offset };
  const role = { kind: "props", component: call.name } as const;
  if (e.live) {
    // A live component re-renders on every action and would lose the state of a live component inside it.
    emit(e, "$$notLive(");
    emitSource(e, name.start, name.end, { kind: "live", component: call.name });
    emit(e, ");\n");
  }
  emit(e, "$$props(");
  emitSource(e, name.start, name.end);
  emit(e, ", ");
  emitMapped(e, "{", name.start, name.end, role);
  for (const attribute of call.attributes) {
    if (attribute.kind === "Attribute") {
      emit(e, "\n");
      emitPropKey(e, attribute.name, nameOffset(e, attribute.span), role);
      emit(e, ": ");
      emitPropValue(e, attribute.value, attribute.span.start.offset, attribute.span.end.offset);
      emit(e, ",");
    } else if (attribute.kind === "Spread") {
      emit(e, "\n...");
      emitExpression(e, attribute.expression);
      emit(e, ",");
    } else if (attribute.kind === "EventHandler") {
      emitCallHandler(e, call, attribute);
    } else if (attribute.kind === "Binding") {
      emitCallBinding(e, call, attribute);
    }
  }
  emit(e, "\n");
  emitMapped(e, "}", name.start, name.end, role);
  emit(e, ");\n");
  // Analysis reports conditional classes and the like on components; their expressions are still checked.
  for (const attribute of call.attributes) {
    if (attribute.kind === "Binding") emitBindingEvent(e, call, attribute);
    else if (!PROP_KINDS.has(attribute.kind)) emitElementAttribute(e, attribute);
  }
  for (const slot of call.slots) emitSlotCheck(e, call, slot);
  for (const part of contentCalls(call.children)) {
    e.parents.set(part, call);
    emitPartCheck(e, call, part);
  }
  if (call.children.length > 0) emitBlock(e, call.children);
  for (const slot of call.slots) emitBlock(e, slot.children);
}

/** The calls written directly in content, through control flow: those a compound component collects (0690). */
function contentCalls(nodes: readonly MarkupNode[]): ComponentCall[] {
  return nodes.flatMap((node): ComponentCall[] => {
    switch (node.kind) {
      case "ComponentCall":
        return [node];
      case "If":
        return node.branches.flatMap((branch) => contentCalls(branch.children));
      case "For":
        return [...contentCalls(node.children), ...contentCalls(node.empty ?? [])];
      case "Match":
        return [...node.cases.flatMap((each) => contentCalls(each.children)), ...contentCalls(node.defaultCase ?? [])];
      default:
        return [];
    }
  });
}

/** `$$part(Parent, Child)`: when `Parent` has a `children:` line, `Child` must be one of its parts (WHIP5007). */
function emitPartCheck(e: Emitter, parent: ComponentCall, part: ComponentCall): void {
  emit(e, "$$part(");
  emitSource(e, parent.nameSpan.start.offset, parent.nameSpan.end.offset);
  emit(e, ", ");
  emitSource(e, part.nameSpan.start.offset, part.nameSpan.end.offset, {
    kind: "part",
    component: part.name,
    parent: parent.name,
  });
  emit(e, ");\n");
}

/**
 * `$$slot(Card, "footer")`: the callee must render the slot with `@render footer` (WHIP3003, decision 0851). The
 * name maps to the slot's name. A call a compound component collects as a part passes its parent, because the
 * parent reads the part's slots itself (decision 0690).
 */
function emitSlotCheck(e: Emitter, call: ComponentCall, slot: Slot): void {
  const head = e.source.slice(slot.span.start.offset, slot.span.end.offset);
  const at = slot.span.start.offset + (/^@slot\s+/.exec(head)?.[0].length ?? 0);
  emit(e, "$$slot(");
  emitSource(e, call.nameSpan.start.offset, call.nameSpan.end.offset);
  emit(e, ", ");
  emitMapped(e, JSON.stringify(slot.name), at, at + slot.name.length, {
    kind: "slot",
    component: call.name,
    name: slot.name,
  });
  const parent = e.parents.get(call);
  if (parent !== undefined) {
    emit(e, ", ");
    emitSource(e, parent.nameSpan.start.offset, parent.nameSpan.end.offset);
  }
  emit(e, ");\n");
}

function emitBlock(e: Emitter, nodes: readonly MarkupNode[]): void {
  emit(e, "{\n");
  emitNodes(e, nodes);
  emit(e, "}\n");
}

function emitFor(e: Emitter, node: For): void {
  emit(e, "for (const ");
  emitCode(e, node.item);
  emit(e, "\n of ");
  emitExpression(e, node.iterable);
  emit(e, ") {\n");
  if (node.index !== null) {
    emit(e, "const ");
    emitName(e, node.index, node.item.span.end.offset, node.iterable.span.start.offset);
    emit(e, ": number = 0;\n");
  }
  if (node.key !== null) emitStatement(e, node.key);
  emitNodes(e, node.children);
  emit(e, "}\n");
  if (node.empty !== null) emitBlock(e, node.empty);
}

/**
 * `@await` (decision 0740): the value goes into a temporary first, so the content's block can declare the loaded
 * value under the same name; `$$awaited` unwraps a `Deferred` or a promise. `@catch error` sees an `unknown`.
 */
function emitAwait(e: Emitter, node: Await): void {
  const temp = fresh(e, "a");
  emit(e, `{\nconst ${temp} = `);
  emitExpression(e, node.value);
  emit(e, ";\n{\nconst ");
  if (node.name === "") emit(e, fresh(e, "n"));
  // Without `as` the name is the value itself, which is mapped already.
  else if (node.nameSpan.start.offset === node.value.span.start.offset) emit(e, node.name);
  else emitMapped(e, node.name, node.nameSpan.start.offset, node.nameSpan.end.offset);
  emit(e, ` = $$awaited(${temp});\n`);
  emitNodes(e, node.children);
  emit(e, "}\n");
  if (node.pending !== null) emitBlock(e, node.pending);
  if (node.catch !== null) {
    emit(e, "{\n");
    if (node.catch.error !== null) emit(e, `const ${node.catch.error}: unknown = $$caught();\n`);
    emitNodes(e, node.catch.children);
    emit(e, "}\n");
  }
  emit(e, "}\n");
}

function emitMatch(e: Emitter, node: Match): void {
  const plain = REFERENCE.test(node.subject.code.trim());
  const temp = plain ? null : fresh(e, "m");
  if (temp !== null) {
    emit(e, `const ${temp} = `);
    emitExpression(e, node.subject);
    emit(e, ";\n");
  }
  emit(e, "switch (");
  if (temp === null) emitCode(e, node.subject);
  else emit(e, temp);
  emit(e, "\n) {\n");
  for (const matchCase of node.cases) {
    emit(e, "case ");
    emitExpression(e, matchCase.test);
    emit(e, ": {\n");
    emitNodes(e, matchCase.children);
    emit(e, "break;\n}\n");
  }
  emit(e, "default: {\n");
  if (node.defaultCase !== null) {
    emitNodes(e, node.defaultCase);
  } else {
    // Every member of a union needs a case: what is left here must be `never` (WHIP3002).
    const subject = node.subject.span;
    emit(e, "$$never(");
    if (temp === null) emitCode(e, node.subject, { kind: "match" });
    else emitMapped(e, temp, subject.start.offset, subject.end.offset, { kind: "match" });
    emit(e, "\n);\n");
  }
  emit(e, "}\n}\n");
}

function emitLet(e: Emitter, node: Let): void {
  emit(e, "const ");
  emitName(e, node.name, node.span.start.offset, node.value.span.start.offset);
  emit(e, " = ");
  emitExpression(e, node.value);
  emit(e, ";\n");
}

function emitNode(e: Emitter, node: MarkupNode): void {
  switch (node.kind) {
    case "Element":
      // `{expr}(...)` names an element of the DOM (decision 0673).
      if (node.tag !== undefined) {
        emit(e, "$$tag(");
        emitExpression(e, node.tag);
        emit(e, ");\n");
      }
      // With a fixed tag, `$event.currentTarget` is that element (decision 0874).
      for (const attribute of node.attributes)
        emitElementAttribute(e, attribute, node.tag === undefined ? node.name : undefined);
      // Like the compiled module, element content shares the enclosing scope.
      emitNodes(e, node.children);
      return;
    case "ComponentCall":
      emitComponentCall(e, node);
      return;
    case "Text":
    case "Markdown":
      emitParts(e, node.content);
      return;
    case "RawHtml":
      emitStatement(e, node.expression);
      return;
    case "If":
      node.branches.forEach((branch, index) => {
        if (branch.test === null) {
          emit(e, "else {\n");
        } else {
          emit(e, index === 0 ? "if (" : "else if (");
          emitCode(e, branch.test);
          emit(e, "\n) {\n");
        }
        emitNodes(e, branch.children);
        emit(e, "}\n");
      });
      return;
    case "For":
      emitFor(e, node);
      return;
    case "Await":
      emitAwait(e, node);
      return;
    case "Match":
      emitMatch(e, node);
      return;
    case "Let":
      emitLet(e, node);
      return;
    case "Children":
      // `@children part.content` (decision 0690) takes content or nothing.
      if (node.expression !== undefined) {
        emit(e, "$$content(");
        emitExpression(e, node.expression);
        emit(e, ");\n");
      }
      return;
    case "Render":
    case "Doctype":
    case "WhippetHead":
    case "LocalComponent":
      // Local components are declared at module scope, as in the compiled module.
      return;
  }
}

/**
 * Writes the shadow statements for a list of sibling nodes.
 *
 * @example
 * ```ts
 * emitNodes(e, file.body);
 * ```
 */
export function emitNodes(e: Emitter, nodes: readonly MarkupNode[]): void {
  for (const node of nodes) emitNode(e, node);
}

/**
 * The local components of a file, in the places the compiled module looks for them.
 *
 * @example
 * ```ts
 * localComponents(file.body).map((node) => node.name); // ["Row"]
 * ```
 */
export function localComponents(nodes: readonly MarkupNode[], found: LocalComponent[] = []): LocalComponent[] {
  for (const node of nodes) {
    if (node.kind === "LocalComponent") found.push(node);
    if (node.kind === "Element" || node.kind === "ComponentCall" || node.kind === "LocalComponent") {
      localComponents(node.children, found);
    }
  }
  return found;
}
