/**
 * Walks a parsed `.whip` file: every markup node, and every piece of embedded code with the role it plays,
 * which decides how Prettier may format it.
 */
import type { ast } from "whippet-lang/compiler";
import { literalText } from "./print/template";

/**
 * How a piece of embedded code is formatted:
 * - `expression`: one expression that stays on its line.
 * - `quoted`: the same, inside a `"`-quoted attribute value, where single-quoted strings read better.
 * - `handler`: an `on:` value; statements that stay on one line, separated by `;`.
 * - `pattern`: a `@for` loop variable.
 * - `import`: an `@import` statement, which may break over lines.
 * - `body`: an action body, printed as indented statements.
 * - `verbatim`: kept as written (types and parameter lists, decision 0072).
 */
export type Role = "expression" | "quoted" | "handler" | "pattern" | "import" | "body" | "verbatim";

/** Calls `visit` for every markup node, parents before children, including the content of `@slot` blocks. */
export function eachNode(nodes: readonly ast.MarkupNode[], visit: (node: ast.MarkupNode) => void): void {
  for (const node of nodes) {
    visit(node);
    for (const children of childBlocks(node)) eachNode(children, visit);
  }
}

/** The blocks of children directly under a node, in source order except for `@match`. */
export function childBlocks(node: ast.MarkupNode): (readonly ast.MarkupNode[])[] {
  switch (node.kind) {
    case "Element":
    case "LocalComponent":
      return [node.children];
    case "ComponentCall":
      return [node.children, ...node.slots.map((slot) => slot.children)];
    case "If":
      return node.branches.map((branch) => branch.children);
    case "For":
      return node.empty === null ? [node.children] : [node.children, node.empty];
    case "Await":
      return [
        node.children,
        ...(node.pending === null ? [] : [node.pending]),
        ...(node.catch === null ? [] : [node.catch.children]),
      ];
    case "Match":
      return [...node.cases.map((arm) => arm.children), ...(node.defaultCase === null ? [] : [node.defaultCase])];
    default:
      return [];
  }
}

function templateCodes(template: ast.Template, visit: (code: ast.Code, role: Role) => void, role: Role): void {
  for (const part of template.parts) if (typeof part !== "string") visit(part, role);
}

function attributeCodes(node: ast.AttributeNode, visit: (code: ast.Code, role: Role) => void): void {
  switch (node.kind) {
    case "Attribute":
    case "Transition":
    case "StyleProperty": {
      const value = node.value;
      if (value === null) return;
      // The printer quotes a value with `"` unless its text holds one (see `print/attributes.ts`).
      if (value.kind === "Template")
        templateCodes(value, visit, literalText(value).includes('"') ? "expression" : "quoted");
      else visit(value, "expression");
      return;
    }
    case "Spread":
    case "ClassToggle":
      visit(node.expression, "expression");
      return;
    case "EventHandler":
      visit(node.handler, "handler");
      return;
    case "Binding":
      visit(node.target, "expression");
      return;
    case "Animate":
      if (node.options !== null) visit(node.options, "expression");
  }
}

function markupCodes(node: ast.MarkupNode, visit: (code: ast.Code, role: Role) => void): void {
  switch (node.kind) {
    case "Element":
    case "ComponentCall":
      // A dynamic tag (decision 0673) is printed as written, with its head.
      if (node.kind === "Element" && node.tag !== undefined) visit(node.tag, "verbatim");
      for (const attribute of node.attributes) attributeCodes(attribute, visit);
      return;
    case "Text":
      templateCodes(node.content, visit, "expression");
      return;
    case "Markdown":
      // Printed verbatim with its block (decision 0162), so its expressions are too.
      templateCodes(node.content, visit, "verbatim");
      return;
    case "RawHtml":
      visit(node.expression, "expression");
      return;
    case "Children":
      if (node.expression !== undefined) visit(node.expression, "expression");
      return;
    case "If":
      for (const branch of node.branches) if (branch.test !== null) visit(branch.test, "expression");
      return;
    case "For":
      visit(node.item, "pattern");
      visit(node.iterable, "expression");
      if (node.key !== null) visit(node.key, "expression");
      return;
    case "Await":
      visit(node.value, "expression");
      return;
    case "Match":
      visit(node.subject, "expression");
      for (const arm of node.cases) visit(arm.test, "expression");
      return;
    case "Let":
      visit(node.value, "expression");
      return;
    case "LocalComponent":
      visit(node.params, "verbatim");
      return;
    default:
      return;
  }
}

function stateCodes(state: ast.State, visit: (code: ast.Code, role: Role) => void): void {
  if (state.schema !== null) visit(state.schema, "expression");
  if (state.type !== null) visit(state.type, "verbatim");
  visit(state.init, "expression");
}

/**
 * Calls `visit` for every piece of embedded code in the file with its role.
 *
 * @example
 * ```ts
 * eachCode(file, (code, role) => console.log(role, code.code));
 * ```
 */
export function eachCode(file: ast.File, visit: (code: ast.Code, role: Role) => void): void {
  for (const node of file.imports) visit(node.statement, "import");
  for (const prop of file.props?.props ?? []) {
    visit(prop.type, "verbatim");
    if (prop.defaultValue !== null) visit(prop.defaultValue, "expression");
  }
  for (const event of file.props?.events ?? []) visit(event.type, "verbatim");
  if (file.route !== null) {
    if (file.route.params !== null) visit(file.route.params.schema, "expression");
    if (file.route.query !== null) visit(file.route.query.schema, "expression");
    for (const load of file.route.loads) visit(load.expression, "expression");
  }
  for (const declaration of file.server?.declarations ?? []) {
    switch (declaration.kind) {
      case "Guard":
      case "Listen":
      case "Load":
        visit(declaration.expression, "expression");
        break;
      case "Refresh":
        break;
      case "State":
        stateCodes(declaration, visit);
        break;
      case "Action":
        for (const param of declaration.params) visit(param.schema, "expression");
        if (declaration.body !== null) visit(declaration.body, "body");
    }
  }
  for (const state of file.client?.states ?? []) stateCodes(state, visit);
  // `fetch` lines (decision 0500): the type as written, the URL and options formatted as expressions.
  for (const line of file.client?.fetches ?? []) {
    if (line.type !== null) visit(line.type, "verbatim");
    visit(line.url, "expression");
    if (line.options !== null) visit(line.options, "expression");
  }
  if (file.style !== null) visit(file.style.source, "verbatim");
  eachNode(file.body, (node) => {
    markupCodes(node, visit);
  });
}
