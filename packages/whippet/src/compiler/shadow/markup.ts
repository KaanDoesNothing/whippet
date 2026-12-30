/**
 * Shadow statements for markup. Every embedded expression becomes a statement in the same scope it has in
 * the compiled module: `@let` is a `const`, `@for` a `for...of`, `@if` an `if`, `@match` a `switch`, and the
 * content passed to a component is a nested block, like the closure the compiler generates.
 */
import type { AttributeNode, Code, ComponentCall, For, Let, LocalComponent, Match, MarkupNode, Template } from "../ast";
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

function emitElementAttribute(e: Emitter, attribute: AttributeNode): void {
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
      emit(e, "\n});\n");
      return;
    case "Binding":
      // A bound value must be one the browser can show: text or a number, or a boolean.
      if (attribute.property === "value" || attribute.property === "checked") {
        emit(e, attribute.property === "value" ? "$$bindValue(" : "$$bindChecked(");
        emitExpression(e, attribute.target);
        emit(e, ");\n");
      } else emitStatement(e, attribute.target);
      return;
  }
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
    }
  }
  emit(e, "\n");
  emitMapped(e, "}", name.start, name.end, role);
  emit(e, ");\n");
  // Analysis reports conditional classes and the like on components; their expressions are still checked.
  for (const attribute of call.attributes) {
    if (attribute.kind !== "Attribute" && attribute.kind !== "Spread") emitElementAttribute(e, attribute);
  }
  if (call.children.length > 0) emitBlock(e, call.children);
  for (const slot of call.slots) emitBlock(e, slot.children);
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
      for (const attribute of node.attributes) emitElementAttribute(e, attribute);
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
    case "Match":
      emitMatch(e, node);
      return;
    case "Let":
      emitLet(e, node);
      return;
    case "Children":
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
