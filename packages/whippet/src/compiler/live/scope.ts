/**
 * Scope analysis on the oxc syntax tree of a piece of embedded TypeScript (decision 0171): which names a piece
 * uses without declaring them, and how. The live compiler decides from this, never from the text, whether an
 * identifier means a state, a load, an action or an import: a local `const page` or a parameter named `page`
 * hides the state `page` exactly as JavaScript scoping says.
 *
 * Covered: `var` hoisting to the function, `let`, `const`, `class` and block-level functions per block,
 * parameters, catch bindings, loop heads, `switch` blocks, named function expressions and class expressions.
 * Types are skipped: an identifier in a type annotation is never a value reference.
 */
import { children, isNode, type AstNode } from "../ts";

/** How a free name is used. */
export interface Reference {
  readonly name: string;
  /** Offsets of the identifier in the piece. */
  readonly start: number;
  readonly end: number;
  /** `"assign"`: `name = …`, `name++`, or a destructuring target. `"mutate"`: `name.x = …`, `delete name.x`. */
  readonly write: "assign" | "mutate" | null;
  /** Written as `{ name }` shorthand, so a replacement must keep the key: `{ name: replacement }`. */
  readonly shorthand: boolean;
  /** The callee of a call, directly (`name()`) or as the root of a member chain (`name.x()`). */
  readonly called: boolean;
}

interface Scope {
  readonly names: Set<string>;
  readonly parent: Scope | null;
}

interface Walk {
  readonly found: Reference[];
}

/** Expression wrappers of TypeScript: only their `expression` is a value. */
const TS_EXPRESSIONS: ReadonlySet<string> = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSTypeAssertion",
  "TSInstantiationExpression",
]);

/** Nodes that only wrap another expression: TypeScript wrappers, parentheses and optional chains. */
const WRAPPERS: ReadonlySet<string> = new Set([...TS_EXPRESSIONS, "ParenthesizedExpression", "ChainExpression"]);

/** Fields that only ever hold types. */
const TYPE_FIELDS: ReadonlySet<string> = new Set([
  "typeAnnotation",
  "returnType",
  "typeParameters",
  "typeArguments",
  "superTypeArguments",
  "implements",
]);

const FUNCTIONS: ReadonlySet<string> = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

function scope(parent: Scope | null, names: Iterable<string> = []): Scope {
  return { names: new Set(names), parent };
}

function resolves(at: Scope, name: string): boolean {
  for (let s: Scope | null = at; s !== null; s = s.parent) if (s.names.has(name)) return true;
  return false;
}

function nodes(value: unknown): AstNode[] {
  return Array.isArray(value) ? (value as unknown[]).filter(isNode) : isNode(value) ? [value] : [];
}

function nameOf(node: AstNode): string {
  return typeof node.name === "string" ? node.name : "";
}

/**
 * The names a binding pattern declares: `a`, `{ a, b: [c] = d }`, `...rest`, `a = 1`.
 *
 * @example
 * ```ts
 * patternNames(parseCode("{ id, tags: [first] }", "pattern")!); // ["id", "first"]
 * ```
 */
export function patternNames(pattern: AstNode, out: string[] = []): string[] {
  switch (pattern.type) {
    case "Identifier":
      out.push(nameOf(pattern));
      break;
    case "ObjectPattern":
      for (const property of nodes(pattern.properties)) {
        const target = property.type === "RestElement" ? property.argument : property.value;
        for (const node of nodes(target)) patternNames(node, out);
      }
      break;
    case "ArrayPattern":
      for (const element of nodes(pattern.elements)) patternNames(element, out);
      break;
    case "AssignmentPattern":
      for (const node of nodes(pattern.left)) patternNames(node, out);
      break;
    case "RestElement":
      for (const node of nodes(pattern.argument)) patternNames(node, out);
      break;
    case "TSParameterProperty":
      for (const node of nodes(pattern.parameter)) patternNames(node, out);
      break;
    default:
      break;
  }
  return out;
}

function declarationNames(declaration: AstNode): string[] {
  return nodes(declaration.declarations).flatMap((declarator) =>
    nodes(declarator.id).flatMap((id) => patternNames(id)),
  );
}

/** `var` declarations anywhere in a function body, outside nested functions and classes. */
function hoistVars(node: AstNode, into: Scope): void {
  if (node.type === "VariableDeclaration" && node.kind === "var") {
    for (const name of declarationNames(node)) into.names.add(name);
  }
  for (const [key, child] of children(node)) {
    if (TYPE_FIELDS.has(key) || FUNCTIONS.has(child.type) || child.type.startsWith("Class")) continue;
    if (child.type.startsWith("TS") && !TS_EXPRESSIONS.has(child.type)) continue;
    hoistVars(child, into);
  }
}

/** Declarations that belong to the block itself: `let`, `const`, `using`, classes and functions. */
function hoistBlock(statements: readonly AstNode[], into: Scope): void {
  for (const statement of statements) {
    const declaration =
      statement.type === "ExportNamedDeclaration" && isNode(statement.declaration) ? statement.declaration : statement;
    if (declaration.type === "VariableDeclaration" && declaration.kind !== "var") {
      for (const name of declarationNames(declaration)) into.names.add(name);
    } else if (
      (declaration.type === "FunctionDeclaration" ||
        declaration.type === "ClassDeclaration" ||
        declaration.type === "TSEnumDeclaration") &&
      isNode(declaration.id)
    ) {
      into.names.add(nameOf(declaration.id));
    }
  }
}

function record(w: Walk, at: Scope, node: AstNode, flags: Omit<Reference, "name" | "start" | "end">): void {
  const name = nameOf(node);
  if (resolves(at, name)) return;
  w.found.push({ name, start: node.start, end: node.end, ...flags });
}

const READ = { write: null, shorthand: false, called: false } as const;

/** Walks the parts of a binding pattern that are values: defaults and computed keys. */
function visitPattern(w: Walk, pattern: AstNode, at: Scope): void {
  switch (pattern.type) {
    case "ObjectPattern":
      for (const property of nodes(pattern.properties)) {
        if (property.type === "RestElement") {
          for (const node of nodes(property.argument)) visitPattern(w, node, at);
          continue;
        }
        if (property.computed === true) for (const key of nodes(property.key)) visit(w, key, at);
        for (const value of nodes(property.value)) visitPattern(w, value, at);
      }
      return;
    case "ArrayPattern":
      for (const element of nodes(pattern.elements)) visitPattern(w, element, at);
      return;
    case "AssignmentPattern":
      for (const left of nodes(pattern.left)) visitPattern(w, left, at);
      for (const right of nodes(pattern.right)) visit(w, right, at);
      return;
    case "RestElement":
      for (const node of nodes(pattern.argument)) visitPattern(w, node, at);
      return;
    case "TSParameterProperty":
      for (const node of nodes(pattern.parameter)) visitPattern(w, node, at);
      return;
    default:
      return;
  }
}

/** Walks an assignment target: names in it are written, members of names are mutated. */
function visitTarget(w: Walk, target: AstNode, at: Scope, shorthand = false): void {
  switch (target.type) {
    case "Identifier":
      record(w, at, target, { write: "assign", shorthand, called: false });
      return;
    case "MemberExpression": {
      let object: AstNode = target;
      while (object.type === "MemberExpression" || WRAPPERS.has(object.type)) {
        if (object.type === "MemberExpression" && object.computed === true) {
          for (const property of nodes(object.property)) visit(w, property, at);
        }
        const next = nodes(object.type === "MemberExpression" ? object.object : object.expression)[0];
        if (next === undefined) return;
        object = next;
      }
      if (object.type === "Identifier") record(w, at, object, { write: "mutate", shorthand: false, called: false });
      else visit(w, object, at);
      return;
    }
    case "ObjectPattern":
      for (const property of nodes(target.properties)) {
        if (property.type === "RestElement") {
          for (const node of nodes(property.argument)) visitTarget(w, node, at);
          continue;
        }
        if (property.computed === true) for (const key of nodes(property.key)) visit(w, key, at);
        for (const value of nodes(property.value)) visitTarget(w, value, at, property.shorthand === true);
      }
      return;
    case "ArrayPattern":
      for (const element of nodes(target.elements)) visitTarget(w, element, at);
      return;
    case "AssignmentPattern":
      for (const left of nodes(target.left)) visitTarget(w, left, at, shorthand);
      for (const right of nodes(target.right)) visit(w, right, at);
      return;
    case "RestElement":
      for (const node of nodes(target.argument)) visitTarget(w, node, at);
      return;
    default:
      if (TS_EXPRESSIONS.has(target.type) || target.type === "ParenthesizedExpression") {
        for (const node of nodes(target.expression)) visitTarget(w, node, at, shorthand);
      } else visit(w, target, at);
  }
}

/** A callee: the identifier or the root of its member chain is marked as called. */
function visitCallee(w: Walk, callee: AstNode, at: Scope): void {
  let root: AstNode = callee;
  const computed: AstNode[] = [];
  while (root.type === "MemberExpression" || TS_EXPRESSIONS.has(root.type) || WRAPPERS.has(root.type)) {
    if (root.type === "MemberExpression" && root.computed === true) computed.push(...nodes(root.property));
    const next = nodes(root.type === "MemberExpression" ? root.object : root.expression)[0];
    if (next === undefined) break;
    root = next;
  }
  if (root.type === "Identifier") record(w, at, root, { write: null, shorthand: false, called: true });
  else visit(w, root, at);
  for (const node of computed) visit(w, node, at);
}

function visitFunction(w: Walk, fn: AstNode, at: Scope): void {
  const inner = scope(at);
  if (fn.type === "FunctionExpression" && isNode(fn.id)) inner.names.add(nameOf(fn.id));
  const params = nodes(fn.params);
  for (const param of params) for (const name of patternNames(param)) inner.names.add(name);
  for (const param of params) visitPattern(w, param, inner);
  const body = nodes(fn.body)[0];
  if (body === undefined) return;
  if (body.type === "BlockStatement") visitBody(w, body, inner);
  else visit(w, body, inner);
}

/** A function body or the root block: hoists into `into` instead of opening another scope. */
function visitBody(w: Walk, block: AstNode, into: Scope): void {
  hoistVars(block, into);
  const statements = nodes(block.body);
  hoistBlock(statements, into);
  for (const statement of statements) visit(w, statement, into);
}

function visitClass(w: Walk, node: AstNode, at: Scope): void {
  const inner = node.type === "ClassExpression" && isNode(node.id) ? scope(at, [nameOf(node.id)]) : at;
  for (const superClass of nodes(node.superClass)) visit(w, superClass, at);
  for (const body of nodes(node.body)) visit(w, body, inner);
}

function visitChildren(w: Walk, node: AstNode, at: Scope): void {
  for (const [key, child] of children(node)) if (!TYPE_FIELDS.has(key)) visit(w, child, at);
}

function visit(w: Walk, node: AstNode, at: Scope): void {
  if (TS_EXPRESSIONS.has(node.type)) {
    for (const expression of nodes(node.expression)) visit(w, expression, at);
    return;
  }
  if (node.type.startsWith("TS")) return;
  switch (node.type) {
    case "Identifier":
      record(w, at, node, READ);
      return;
    case "MemberExpression":
      for (const object of nodes(node.object)) visit(w, object, at);
      if (node.computed === true) for (const property of nodes(node.property)) visit(w, property, at);
      return;
    case "Property":
      if (node.computed === true) for (const key of nodes(node.key)) visit(w, key, at);
      for (const value of nodes(node.value)) {
        if (node.shorthand === true && value.type === "Identifier") {
          record(w, at, value, { write: null, shorthand: true, called: false });
        } else visit(w, value, at);
      }
      return;
    case "MethodDefinition":
    case "PropertyDefinition":
    case "AccessorProperty":
      if (node.computed === true) for (const key of nodes(node.key)) visit(w, key, at);
      for (const value of nodes(node.value)) visit(w, value, at);
      return;
    case "LabeledStatement":
      for (const body of nodes(node.body)) visit(w, body, at);
      return;
    case "BreakStatement":
    case "ContinueStatement":
    case "MetaProperty":
      return;
    case "CallExpression":
    case "NewExpression":
      for (const callee of nodes(node.callee)) visitCallee(w, callee, at);
      for (const argument of nodes(node.arguments)) visit(w, argument, at);
      return;
    case "AssignmentExpression":
      for (const left of nodes(node.left)) visitTarget(w, left, at);
      for (const right of nodes(node.right)) visit(w, right, at);
      return;
    case "UpdateExpression":
      for (const argument of nodes(node.argument)) visitTarget(w, argument, at);
      return;
    case "UnaryExpression":
      for (const argument of nodes(node.argument)) {
        if (node.operator === "delete" && argument.type === "MemberExpression") visitTarget(w, argument, at);
        else visit(w, argument, at);
      }
      return;
    case "VariableDeclaration":
      for (const declarator of nodes(node.declarations)) {
        for (const id of nodes(declarator.id)) visitPattern(w, id, at);
        for (const init of nodes(declarator.init)) visit(w, init, at);
      }
      return;
    case "FunctionDeclaration":
    case "FunctionExpression":
    case "ArrowFunctionExpression":
      visitFunction(w, node, at);
      return;
    case "ClassDeclaration":
    case "ClassExpression":
      visitClass(w, node, at);
      return;
    case "BlockStatement":
    case "StaticBlock": {
      const inner = scope(at);
      const statements = nodes(node.body);
      hoistBlock(statements, inner);
      for (const statement of statements) visit(w, statement, inner);
      return;
    }
    case "ForStatement": {
      const inner = scope(at);
      for (const init of nodes(node.init)) {
        if (init.type === "VariableDeclaration") hoistBlock([init], inner);
      }
      visitChildren(w, node, inner);
      return;
    }
    case "ForInStatement":
    case "ForOfStatement": {
      const inner = scope(at);
      for (const left of nodes(node.left)) {
        if (left.type === "VariableDeclaration") {
          hoistBlock([left], inner);
          visit(w, left, inner);
        } else visitTarget(w, left, at);
      }
      for (const right of nodes(node.right)) visit(w, right, at);
      for (const body of nodes(node.body)) visit(w, body, inner);
      return;
    }
    case "SwitchStatement": {
      for (const discriminant of nodes(node.discriminant)) visit(w, discriminant, at);
      const inner = scope(at);
      const cases = nodes(node.cases);
      hoistBlock(
        cases.flatMap((c) => nodes(c.consequent)),
        inner,
      );
      for (const c of cases) visitChildren(w, c, inner);
      return;
    }
    case "CatchClause": {
      const inner = scope(at);
      for (const param of nodes(node.param)) {
        for (const name of patternNames(param)) inner.names.add(name);
        visitPattern(w, param, inner);
      }
      for (const body of nodes(node.body)) visit(w, body, inner);
      return;
    }
    default:
      visitChildren(w, node, at);
  }
}

/**
 * Every name a piece of code uses without declaring it, in source order, with how it is used. `bound` names
 * are declared around the piece (an action's parameters, template `@let` and `@for` names), so they are not free.
 * A `BlockStatement` root is treated as a function body: its declarations hide outer names everywhere in it.
 *
 * @example
 * ```ts
 * const body = parseCode("const page = 2; q = page", "statements")!;
 * freeReferences(body).map((ref) => `${ref.name}:${ref.write ?? "read"}`); // ["q:assign"]
 * ```
 */
export function freeReferences(root: AstNode, bound: Iterable<string> = []): Reference[] {
  const w: Walk = { found: [] };
  const top = scope(null, bound);
  if (root.type === "BlockStatement") visitBody(w, root, top);
  else visit(w, root, top);
  return w.found.sort((a, b) => a.start - b.start);
}
