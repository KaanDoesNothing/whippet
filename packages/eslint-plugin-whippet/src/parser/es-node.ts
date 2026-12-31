/**
 * A structural view of the ESTree nodes that `@typescript-eslint/parser` returns. The plugin moves these
 * nodes between trees and rewrites their positions, so it only needs their shape, not their full types.
 */

/**
 * A 1-based line and 0-based column, as ESLint expects.
 *
 * @example
 * ```ts
 * const start: Point = node.loc.start; // { line: 3, column: 2 }
 * ```
 */
export interface Point {
  line: number;
  column: number;
}

/**
 * ESLint's `SourceLocation`.
 *
 * @example
 * ```ts
 * const { start, end }: Location = node.loc;
 * console.log(`${start.line}:${start.column}-${end.line}:${end.column}`);
 * ```
 */
export interface Location {
  start: Point;
  end: Point;
}

/**
 * Any ESTree node, token or comment: a `type`, a `range` and a `loc`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipLoad: (node) => console.log(node.expression.type) }; // "CallExpression"
 * ```
 */
export interface EsNode {
  type: string;
  range: [number, number];
  loc: Location;
  [key: string]: unknown;
}

/**
 * Tells whether a value is an ESTree node.
 *
 * @example
 * ```ts
 * isEsNode({ type: "Identifier", range: [0, 1], loc }); // true
 * isEsNode("text"); // false
 * ```
 */
export function isEsNode(value: unknown): value is EsNode {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}

/**
 * The child node stored under `key`. Throws when it is missing, which means the virtual module and the code
 * reading it disagree: a bug in this plugin, never a problem in the linted file.
 *
 * @example
 * ```ts
 * const expression = child(statement, "expression");
 * ```
 */
export function child(node: EsNode, key: string): EsNode {
  const value = node[key];
  if (!isEsNode(value)) throw new Error(`whippet eslint parser: expected ${node.type}.${key} to be a node.`);
  return value;
}

/**
 * The child node under `key`, or `null` when there is none.
 *
 * @example
 * ```ts
 * const annotation = optionalChild(identifier, "typeAnnotation");
 * ```
 */
export function optionalChild(node: EsNode, key: string): EsNode | null {
  const value = node[key];
  return isEsNode(value) ? value : null;
}

/**
 * The child node list under `key`, skipping holes such as those in `[a, , b]`.
 *
 * @example
 * ```ts
 * const statements = children(block, "body");
 * ```
 */
export function children(node: EsNode, key: string): EsNode[] {
  const value = node[key];
  if (!Array.isArray(value)) throw new Error(`whippet eslint parser: expected ${node.type}.${key} to be a list.`);
  return value.filter(isEsNode);
}
