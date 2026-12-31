/**
 * `parseForESLint` for `.whip` files.
 *
 * 1. The Whippet parser checks the file; its first error becomes ESLint's fatal parse error.
 * 2. `virtual.ts` writes the embedded TypeScript into a virtual module, which `@typescript-eslint/parser`
 *    parses and analyses for scopes.
 * 3. Every node, token and comment gets its `.whip` position back through the mapping table. Generated
 *    scaffolding (wrapping parentheses, `const` keywords) has no source position and is dropped.
 * 4. The builder closures wrap the real nodes in `Whip*` template nodes, and the scopes of generated blocks
 *    are attached to the template nodes that replace them.
 */
import { parseForESLint as parseTypeScript } from "@typescript-eslint/parser";
import { parse } from "whippet-lang/compiler";
import { autoImportNames } from "./auto-imports";
import { whipComments } from "./comments";
import { isEsNode, type EsNode } from "./es-node";
import { createLocator, locationOf, type Locator } from "./lines";
import { mapEnd, mapStart, type Segment } from "./mapping";
import { WHIP_VISITOR_KEYS, type WhipNode } from "./nodes";
import { virtualModule, type Resolver } from "./virtual";
import type { File } from "./whip-ast";

type TypeScriptResult = ReturnType<typeof parseTypeScript>;
type ScopeManager = TypeScriptResult["scopeManager"];
type Keys = Readonly<Record<string, readonly string[] | undefined>>;

/**
 * Names the compiler provides without a declaration. They resolve as globals, so `no-undef` accepts them and
 * a local declaration shadows them as it would in the compiled module.
 */
const IMPLICIT_NAMES = ["ctx", "t", "fail", "dispatch", "redirect", "errors", "pending"];

/**
 * Implicit names of a file: `@route` adds `notFound` and `defer` (decision 0740), and `params` and `query` when it
 * gives them no schema.
 */
function implicitNames(file: File): string[] {
  const { route } = file;
  if (route === null) return IMPLICIT_NAMES;
  return [
    ...IMPLICIT_NAMES,
    "notFound",
    "defer",
    ...(route.params === null ? ["params"] : []),
    ...(route.query === null ? ["query"] : []),
  ];
}

/**
 * Parser services: those of `@typescript-eslint/parser` plus the Whippet syntax tree.
 *
 * @example
 * ```ts
 * const services = context.sourceCode.parserServices as WhipParserServices;
 * services.whippet.file.body.length;
 * ```
 */
export interface WhipParserServices {
  readonly whippet: { readonly file: File };
  readonly [key: string]: unknown;
}

/**
 * The result ESLint expects from a custom parser.
 *
 * @example
 * ```ts
 * const result: WhipParseResult = parser.parseForESLint(source, { filePath: "app/pages/index.whip" });
 * result.services.whippet.file; // the Whippet syntax tree
 * ```
 */
export interface WhipParseResult {
  readonly ast: EsNode;
  readonly scopeManager: ScopeManager;
  readonly visitorKeys: Readonly<Record<string, readonly string[]>>;
  readonly services: WhipParserServices;
}

/** A parse failure in ESLint's format: 1-based line and column. */
class WhipSyntaxError extends SyntaxError {
  readonly lineNumber: number;
  readonly column: number;
  readonly index: number;

  constructor(message: string, index: number, locate: Locator) {
    super(message);
    const point = locate(index);
    this.index = index;
    this.lineNumber = point.line;
    this.column = point.column + 1;
  }
}

/** Calls `visit` for every node under `root`, children first, with the keys ESLint would follow. */
function walk(root: EsNode, keys: Keys, visit: (node: EsNode) => void): void {
  const go = (node: EsNode): void => {
    for (const child of childNodes(node, keys)) go(child);
    visit(node);
  };
  go(root);
}

function childNodes(node: EsNode, keys: Keys): EsNode[] {
  const result: EsNode[] = [];
  for (const key of keys[node.type] ?? []) {
    const value = node[key];
    if (Array.isArray(value)) {
      for (const item of value) if (isEsNode(item)) result.push(item);
    } else if (isEsNode(value)) result.push(value);
  }
  return result;
}

/**
 * Gives every node its `.whip` position. A node whose ends both map is placed there; generated wrappers
 * take the range of their placed children. Returns the nodes that could not be placed at all.
 */
function remap(root: EsNode, keys: Keys, segments: readonly Segment[], locate: Locator): Set<EsNode> {
  const unplaced = new Set<EsNode>();
  walk(root, keys, (node) => {
    const from = mapStart(segments, node.range[0]);
    const to = mapEnd(segments, node.range[1]);
    if (from !== null && to !== null && from <= to) {
      node.range = [from, to];
      node.loc = locationOf(locate, from, to);
      return;
    }
    const placed = childNodes(node, keys).filter((child) => !unplaced.has(child));
    const first = placed.reduce((min, child) => Math.min(min, child.range[0]), Number.POSITIVE_INFINITY);
    const last = placed.reduce((max, child) => Math.max(max, child.range[1]), Number.NEGATIVE_INFINITY);
    if (placed.length === 0) {
      unplaced.add(node);
      return;
    }
    node.range = [first, last];
    node.loc = locationOf(locate, first, last);
  });
  return unplaced;
}

/** Tokens or comments with a source position, in source order; generated ones are dropped. */
function remapList(list: unknown, segments: readonly Segment[], locate: Locator): EsNode[] {
  if (!Array.isArray(list)) return [];
  const result: EsNode[] = [];
  for (const item of list) {
    if (!isEsNode(item)) continue;
    const from = mapStart(segments, item.range[0]);
    const to = mapEnd(segments, item.range[1]);
    if (from === null || to === null) continue;
    item.range = [from, to];
    item.loc = locationOf(locate, from, to);
    result.push(item);
  }
  return result.sort((a, b) => a.range[0] - b.range[0]);
}

/**
 * Nodes that are still unplaced get an empty range: inside the final tree at their parent's start, so
 * every node ESLint visits lies inside its parent; outside it (generated nodes that only scopes refer to)
 * at the start of the file.
 */
function placeLeftovers(program: EsNode, keys: Keys, unplaced: Set<EsNode>, locate: Locator): void {
  const go = (node: EsNode, at: number): void => {
    if (unplaced.delete(node)) {
      node.range = [at, at];
      node.loc = locationOf(locate, at, at);
    }
    for (const child of childNodes(node, keys)) go(child, node.range[0]);
  };
  go(program, 0);
  for (const node of unplaced) {
    node.range = [0, 0];
    node.loc = locationOf(locate, 0, 0);
  }
}

/**
 * Declares the implicit names, marks compiler-proved variables as used, and lets `getScope()` on a template
 * node find the scopes of the generated block it replaces.
 */
function finishScopes(
  manager: ScopeManager,
  names: readonly string[],
  used: ReadonlySet<unknown>,
  targets: readonly [EsNode, WhipNode][],
): void {
  manager.addGlobals([...names]);
  for (const name of names) {
    const variable = manager.globalScope?.set.get(name);
    if (variable !== undefined) variable.eslintUsed = true;
  }
  for (const scope of manager.scopes) {
    for (const variable of scope.variables) {
      if (variable.defs.some((def) => used.has(def.name))) variable.eslintUsed = true;
    }
  }
  // The scope manager keys scopes by its own node type; template nodes are plain objects of the same shape.
  const nodeToScope: WeakMap<object, ScopeManager["scopes"]> = manager.nodeToScope;
  for (const [synthetic, target] of targets) {
    const scopes = nodeToScope.get(synthetic);
    if (scopes !== undefined) nodeToScope.set(target, [...(nodeToScope.get(target) ?? []), ...scopes]);
  }
}

/** A TypeScript syntax error in the virtual module, moved to its `.whip` position. */
function typeScriptError(cause: unknown, segments: readonly Segment[], locate: Locator): unknown {
  if (!(cause instanceof Error)) return cause;
  const index = "index" in cause && typeof cause.index === "number" ? cause.index : 0;
  return new WhipSyntaxError(cause.message, mapStart(segments, index) ?? 0, locate);
}

/**
 * Parses a `.whip` file for ESLint.
 *
 * @example
 * ```ts
 * const { ast } = parseForESLint("@props\n  name: string\n\nh1 Hello {name}", { filePath: "Hello.whip" });
 * ast.body; // [WhipProps, WhipElement]
 * ```
 */
export function parseForESLint(code: string, options?: { readonly filePath?: string } | null): WhipParseResult {
  const filename = options?.filePath ?? "file.whip";
  const locate = createLocator(code);
  const parsed = parse(code, filename);
  const error = parsed.diagnostics.find((d) => d.severity === "error");
  if (error !== undefined) {
    throw new WhipSyntaxError(`${error.code}: ${error.message}`, error.span.start.offset, locate);
  }

  const virtual = virtualModule(parsed.file, code);
  let ts: TypeScriptResult;
  try {
    ts = parseTypeScript(virtual.code, {
      comment: true,
      ecmaVersion: "latest",
      loc: true,
      range: true,
      sourceType: "module",
      tokens: true,
    });
  } catch (cause) {
    throw typeScriptError(cause, virtual.segments, locate);
  }

  const visitorKeys: Record<string, readonly string[]> = { ...ts.visitorKeys, ...WHIP_VISITOR_KEYS };
  const program: unknown = ts.ast;
  if (!isEsNode(program)) throw new Error("whippet eslint parser: no Program from the TypeScript parser.");

  const byStart = new Map<number, EsNode[]>();
  walk(program, visitorKeys, (node) => {
    const list = byStart.get(node.range[0]) ?? [];
    list.push(node);
    byStart.set(node.range[0], list);
    // ESLint sets `parent` only on nodes it visits. Generated nodes that only scopes refer to (the
    // `const` behind `@let`) need one too, because `no-unused-vars` walks up from a definition.
    for (const child of childNodes(node, visitorKeys)) child.parent = node;
  });
  program.parent = null;
  const unplaced = remap(program, visitorKeys, virtual.segments, locate);

  const used = new Set<unknown>();
  const scopeTargets: [EsNode, WhipNode][] = [];
  const resolver: Resolver = {
    at(at, type) {
      const found = byStart.get(at)?.find((node) => node.type === type);
      if (found === undefined) throw new Error(`whippet eslint parser: no ${type} at virtual offset ${at}.`);
      return found;
    },
    make<T extends WhipNode>(node: Omit<T, "range" | "loc" | "parent">, from: number, to: number): T {
      // The caller gives every field but the position; adding it completes `T`, which TypeScript cannot
      // prove for a generic type.
      return { ...node, range: [from, to], loc: locationOf(locate, from, to) } as T;
    },
    scope(synthetic, target) {
      scopeTargets.push([synthetic, target]);
    },
    place(node, from, to) {
      node.range = [from, to];
      node.loc = locationOf(locate, from, to);
      unplaced.delete(node);
    },
    used(identifier) {
      used.add(identifier);
    },
  };
  const body = virtual.build(resolver).sort((a, b) => a.range[0] - b.range[0]);
  // Opt-in auto-imports of the project count as declared (decision 0447).
  const autoImported = options?.filePath === undefined ? [] : autoImportNames(options.filePath);
  finishScopes(ts.scopeManager, [...implicitNames(parsed.file), ...autoImported], used, scopeTargets);

  const tokens = remapList(program.tokens, virtual.segments, locate);
  const comments = [
    ...remapList(program.comments, virtual.segments, locate),
    ...whipComments(code, parsed.file, locate),
  ].sort((a, b) => a.range[0] - b.range[0]);
  Object.assign(program, { body, range: [0, code.length], loc: locationOf(locate, 0, code.length), tokens, comments });
  placeLeftovers(program, visitorKeys, unplaced, locate);

  return {
    ast: program,
    scopeManager: ts.scopeManager,
    visitorKeys,
    services: { ...ts.services, whippet: { file: parsed.file } },
  };
}
