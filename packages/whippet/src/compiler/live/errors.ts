/**
 * The keys `errors` can have in a live component's template: every key of every `fail({ ... })` in `@server`
 * (decision 0171). `whippet check` types `errors.key` with them, so a misspelled key is a type error.
 */
import type { Code, File } from "../ast";
import { eachChild, isNode, parseCode, type AstNode } from "../ts";
import { freeReferences } from "./scope";

/** Every call node in a tree, outermost first. */
function calls(node: AstNode, out: AstNode[] = []): AstNode[] {
  if (node.type === "CallExpression") out.push(node);
  eachChild(node, (child) => calls(child, out));
  return out;
}

/** The literal keys of an object expression, or `null` when one is computed or spread. */
function literalKeys(node: AstNode): string[] | null {
  if (node.type !== "ObjectExpression" || !Array.isArray(node.properties)) return null;
  const keys: string[] = [];
  for (const property of node.properties as unknown[]) {
    if (!isNode(property) || property.type !== "Property" || property.computed === true) return null;
    const key = property.key;
    if (isNode(key) && key.type === "Identifier" && typeof key.name === "string") keys.push(key.name);
    else if (isNode(key) && key.type === "Literal" && typeof key.value === "string") keys.push(key.value);
    else return null;
  }
  return keys;
}

/** Keys from one piece of server code; `null` when `fail` is used in a way that hides its keys. */
function keysIn(code: Code, kind: "expression" | "statements", bound: readonly string[]): string[] | null {
  const tree = parseCode(code.code, kind);
  if (tree === null) return [];
  const uses = freeReferences(tree, bound).filter((ref) => ref.name === "fail");
  if (uses.length === 0) return [];
  const byCallee = new Map<number, AstNode>();
  for (const call of calls(tree)) {
    const callee = call.callee;
    if (isNode(callee) && callee.type === "Identifier") byCallee.set(callee.start, call);
  }
  const keys: string[] = [];
  for (const use of uses) {
    const call = byCallee.get(use.start);
    const first = call !== undefined && Array.isArray(call.arguments) ? (call.arguments as unknown[])[0] : undefined;
    const found = isNode(first) ? literalKeys(first) : null;
    if (found === null) return null;
    keys.push(...found);
  }
  return keys;
}

/**
 * The keys of `errors`, sorted, or `null` when some `fail` call passes something other than an object literal
 * with plain keys (then any string key is possible).
 *
 * @example
 * ```ts
 * failKeys(file); // ["list"] for `return fail({ list: "Order 3 was already changed." })`
 * ```
 */
export function failKeys(file: File): string[] | null {
  const keys = new Set<string>();
  for (const declaration of file.server?.declarations ?? []) {
    let found: string[] | null = [];
    if (declaration.kind === "Action" && declaration.body !== null) {
      found = keysIn(
        declaration.body,
        "statements",
        declaration.params.map((param) => param.name),
      );
    } else if (declaration.kind === "Guard" || declaration.kind === "Listen" || declaration.kind === "Load") {
      found = keysIn(declaration.expression, "expression", []);
    } else if (declaration.kind === "State") {
      found = keysIn(declaration.init, "expression", []);
    }
    if (found === null) return null;
    for (const key of found) keys.add(key);
  }
  return [...keys].sort();
}
