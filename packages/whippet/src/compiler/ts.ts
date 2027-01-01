/**
 * The only module that talks to `oxc-parser`. It checks that a piece of embedded TypeScript is valid
 * for its role (an expression, statements, a type, parameters, a binding pattern or an import) and
 * reports problems as offsets into that piece, which the parser maps back to the `.whip` file.
 *
 * Each piece is wrapped in a little scaffold so oxc parses it in the right grammar. The scaffold ends
 * with a line break before its closing token, so a trailing `//` comment cannot swallow it.
 *
 * Since live components (decision 0171) it also hands out the syntax tree of a piece, for scope analysis.
 *
 * The import stays static: the package is ES-only, and Node before 22.12 (the VS Code server) cannot `require` it.
 * `whippet build` makes it lazy in the server bundle instead (`lazyParserPlugin`, decision 0880).
 */
import { parseSync, visitorKeys } from "oxc-parser";
import type { Program } from "oxc-parser";

/** The grammatical role of a piece of embedded TypeScript. */
export type CodeKind = "expression" | "statements" | "type" | "params" | "pattern";

/** A problem inside a piece of code; `start` and `end` are offsets into that piece. */
export interface TsProblem {
  readonly message: string;
  readonly start: number;
  readonly end: number;
  readonly help: string | null;
}

const SCAFFOLD: Readonly<Record<CodeKind, readonly [string, string]>> = {
  expression: ["(", "\n)"],
  statements: ["async function __whip() {\n", "\n}"],
  type: ["type __Whip = ", "\n;"],
  params: ["function __whip(", "\n) {}"],
  pattern: ["for (const ", "\n of []);"],
};

const EXPECTED: Readonly<Record<CodeKind, string>> = {
  expression: "Expected a single expression.",
  statements: "Expected statements.",
  type: "Expected a single type.",
  params: "Expected a parameter list.",
  pattern: "Expected a name or a destructuring pattern.",
};

interface Run {
  readonly program: Program | null;
  readonly problems: TsProblem[];
}

/**
 * Results of one compile, so each piece of code is parsed by oxc once although the parser checks it and analysis
 * and code generation read its tree (decision 0256). It lives only while {@link withParseCache} runs, so nothing
 * is kept between compiles and benchmarks of one compile stay honest.
 */
interface ParseCache {
  /** oxc results by the exact source given to oxc, scaffold included. */
  readonly runs: Map<string, Run>;
  /** {@link parseCode} results by role and code; their offsets are already shifted. */
  readonly trees: Map<string, AstNode | null>;
}

let cache: ParseCache | null = null;

/**
 * Runs `fn` with a cache that parses each piece of embedded code once, however often the compiler asks for it.
 * The cache is dropped when `fn` returns, so the compiler keeps no state between calls. Nested calls share the
 * outer cache.
 *
 * @example
 * ```ts
 * const result = withParseCache(() => compileSteps(source));
 * ```
 */
export function withParseCache<T>(fn: () => T): T {
  if (cache !== null) return fn();
  cache = { runs: new Map(), trees: new Map() };
  try {
    return fn();
  } finally {
    cache = null;
  }
}

function run(source: string): Run {
  const cached = cache?.runs.get(source);
  if (cached !== undefined) return cached;
  const result = parse(source);
  cache?.runs.set(source, result);
  return result;
}

function parse(source: string): Run {
  try {
    const result = parseSync("whip.ts", source, { lang: "ts", sourceType: "module" });
    const problems = result.errors.map((error) => {
      const label = error.labels[0];
      return {
        message: error.message,
        start: label?.start ?? 0,
        end: label?.end ?? source.length,
        help: error.helpMessage,
      };
    });
    return { program: result.program, problems };
  } catch (error) {
    // oxc is native code; if it ever fails, report it at the piece instead of crashing the compiler.
    const message = error instanceof Error ? error.message : String(error);
    return { program: null, problems: [{ message, start: 0, end: source.length, help: null }] };
  }
}

/**
 * Checks one piece of TypeScript in the given role. Returns the first problem only: later ones are
 * usually consequences of the first.
 *
 * @example
 * ```ts
 * checkCode("a +", "expression"); // [{ message: "Unexpected token", start: 3, end: 4, help: null }]
 * checkCode("user.name", "expression"); // []
 * ```
 */
export function checkCode(code: string, kind: CodeKind): TsProblem[] {
  if (isSimpleCode(code, kind)) return [];
  const [prefix, suffix] = SCAFFOLD[kind];
  const wrapped = prefix + code + suffix;
  const { program, problems } = run(wrapped);
  const clamp = (offset: number): number => Math.min(Math.max(offset - prefix.length, 0), code.length);
  const first = problems[0];
  if (first !== undefined) {
    return [{ message: first.message, start: clamp(first.start), end: clamp(first.end), help: first.help }];
  }
  if (program === null || !fillsScaffold(program, kind, wrapped.length)) {
    return [{ message: EXPECTED[kind], start: 0, end: code.length, help: null }];
  }
  return [];
}

/** An ASCII name, optionally followed by `.name` or `?.name` steps: `user`, `row.id`, `user?.address.city`. */
const SIMPLE_PATH = /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)*$/;
const SIMPLE_NAME = /^[A-Za-z_$][\w$]*$/;
/** `null`, `true`, `false`, a decimal number without a leading zero, or a quoted string without escapes. */
const SIMPLE_LITERAL = /^(?:null|true|false|(?:0|[1-9]\d*)(?:\.\d+)?|"[^"\\\r\n]*"|'[^'\\\r\n]*')$/;

/**
 * Words that cannot start an expression or name a binding in a strict-mode module. `this`, `null`, `true` and
 * `false` can, but they are listed too so that only plain names take the fast path.
 */
const RESERVED = new Set(
  (
    "await break case catch class const continue debugger default delete do else enum export extends false finally " +
    "for function if implements import in instanceof interface let new null package private protected public " +
    "return static super switch this throw true try typeof var void while with yield arguments eval"
  ).split(" "),
);

/**
 * Whether `code` is a plain name or property path that is certainly valid in its role, so oxc need not parse
 * it. Most template expressions are such paths, and one oxc call costs far more than this test (decision 0251).
 * Anything else, including every reserved word, goes to oxc as before.
 */
function isSimpleCode(code: string, kind: CodeKind): boolean {
  if (kind === "expression" && SIMPLE_LITERAL.test(code)) return true;
  const pattern = kind === "expression" ? SIMPLE_PATH : kind === "pattern" ? SIMPLE_NAME : null;
  if (!pattern?.test(code)) return false;
  const end = code.search(/\?|\./);
  return !RESERVED.has(end === -1 ? code : code.slice(0, end));
}

/** True when the program is exactly the scaffold, so the code did not close it early and add more. */
function fillsScaffold(program: Program, kind: CodeKind, length: number): boolean {
  const statement = program.body[0];
  if (program.body.length !== 1 || statement === undefined) return false;
  if (statement.start !== 0 || statement.end !== length) return false;
  if (kind !== "expression") return true;
  return (
    statement.type === "ExpressionStatement" &&
    statement.expression.type === "ParenthesizedExpression" &&
    statement.expression.end === length
  );
}

/** What the compiler needs to know about an `@import` statement. */
export interface ImportInfo {
  /** The module specifier as written, without quotes. */
  readonly source: string;
  readonly typeOnly: boolean;
}

/**
 * Parses one ES import statement.
 *
 * @example
 * ```ts
 * parseImport('import type { User } from "../db"').info; // { source: "../db", typeOnly: true }
 * ```
 */
export function parseImport(code: string): { info: ImportInfo | null; problems: TsProblem[] } {
  const { program, problems } = run(code);
  const first = problems[0];
  if (first !== undefined) return { info: null, problems: [first] };
  const statement = program?.body[0];
  if (program?.body.length !== 1 || statement?.type !== "ImportDeclaration") {
    const problem = { message: "Expected one import statement.", start: 0, end: code.length, help: null };
    return { info: null, problems: [problem] };
  }
  return {
    info: { source: statement.source.value, typeOnly: statement.importKind === "type" },
    problems: [],
  };
}

/**
 * A node of oxc's ESTree-shaped syntax tree, seen structurally: its `type`, its range and its fields. Scope
 * analysis walks any node through {@link childKeys}, so it never needs oxc's full node union.
 */
export interface AstNode {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly [field: string]: unknown;
}

/** The roles {@link parseCode} returns a tree for. */
export type TreeKind = "expression" | "statements" | "pattern";

/**
 * Whether a field holds a child node: an object with a string `type`.
 *
 * @example
 * ```ts
 * isNode({ type: "Identifier", start: 0, end: 1, name: "a" }); // true
 * ```
 */
export function isNode(value: unknown): value is AstNode {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}

/**
 * The fields of a node type that hold child nodes, in source order.
 *
 * @example
 * ```ts
 * childKeys("MemberExpression"); // ["object", "property"]
 * ```
 */
export function childKeys(type: string): readonly string[] {
  return visitorKeys[type] ?? [];
}

/**
 * Calls `visit` for each child node of `node` in source order, with the field it sits in. Only the fields oxc
 * lists for the node's type are read, and no list is built: every walk of a tree goes through here, so it is the
 * compiler's hottest loop (decision 0256).
 *
 * @example
 * ```ts
 * const keys: string[] = [];
 * eachChild(member, (_child, key) => keys.push(key)); // keys: ["object", "property"]
 * ```
 */
export function eachChild(node: AstNode, visit: (child: AstNode, key: string) => void): void {
  for (const key of childKeys(node.type)) {
    const value = node[key];
    if (Array.isArray(value)) {
      for (const item of value as unknown[]) if (isNode(item)) visit(item, key);
    } else if (isNode(value)) visit(value, key);
  }
}

/** Moves every `start` and `end` in a tree by `-delta`, so offsets refer to the piece instead of the scaffold. */
function shift(node: AstNode, delta: number): void {
  // oxc returns plain mutable objects; `AstNode` only shows them read-only to the rest of the compiler.
  const mutable = node as { start: number; end: number };
  mutable.start -= delta;
  mutable.end -= delta;
  eachChild(node, (child) => {
    shift(child, delta);
  });
}

/** The node a scaffold wraps: the parenthesized expression, the function body, or the loop's binding. */
function inner(statement: AstNode, kind: TreeKind): AstNode | null {
  if (kind === "expression") {
    const wrapped = statement.expression;
    return isNode(wrapped) && isNode(wrapped.expression) ? wrapped.expression : null;
  }
  if (kind === "statements") return isNode(statement.body) ? statement.body : null;
  const left = statement.left;
  const declarations = isNode(left) && Array.isArray(left.declarations) ? (left.declarations as unknown[]) : [];
  const first = declarations[0];
  return isNode(first) && isNode(first.id) ? first.id : null;
}

/**
 * Parses a piece of embedded TypeScript in its role and returns its syntax tree with offsets into the piece:
 * the expression itself, the block holding the statements, or the binding pattern. Returns `null` when the
 * piece does not parse; the parser has reported that already.
 *
 * @example
 * ```ts
 * parseCode("edit(user.id)", "expression")?.type; // "CallExpression"
 * ```
 */
export function parseCode(code: string, kind: TreeKind): AstNode | null {
  const key = `${kind}:${code}`;
  const cached = cache?.trees.get(key);
  if (cached !== undefined) return cached;
  const node = parseTree(code, kind);
  cache?.trees.set(key, node);
  return node;
}

function parseTree(code: string, kind: TreeKind): AstNode | null {
  const [prefix, suffix] = SCAFFOLD[kind];
  const { program, problems } = run(prefix + code + suffix);
  if (program === null || problems.length > 0) return null;
  const statement: unknown = program.body[0];
  const node = isNode(statement) ? inner(statement, kind) : null;
  if (node !== null) shift(node, prefix.length);
  return node;
}

/**
 * Parses a whole TypeScript module, such as a template's shadow, and returns its `Program` node, or `null` when
 * it does not parse. Auto-imports read the names a template uses from it (decision 0446).
 *
 * @example
 * ```ts
 * parseModule('import a from "a";\na(b);')?.type; // "Program"
 * ```
 */
export function parseModule(code: string): AstNode | null {
  const { program, problems } = run(code);
  if (program === null || problems.length > 0) return null;
  const node: unknown = program;
  return isNode(node) ? node : null;
}

/**
 * The local names an import statement binds to values; `import type` and `type` specifiers bind none.
 * Returns an empty list for anything that is not one valid import statement.
 *
 * @example
 * ```ts
 * importNames('import Card, { type User, date as d } from "./x"'); // ["Card", "d"]
 * ```
 */
export function importNames(code: string): string[] {
  const { program, problems } = run(code);
  const statement: unknown = program?.body[0];
  if (problems.length > 0 || !isNode(statement) || statement.type !== "ImportDeclaration") return [];
  if (statement.importKind === "type") return [];
  const specifiers = Array.isArray(statement.specifiers) ? (statement.specifiers as unknown[]) : [];
  return specifiers
    .filter(isNode)
    .filter((specifier) => specifier.importKind !== "type")
    .map((specifier) =>
      isNode(specifier.local) && typeof specifier.local.name === "string" ? specifier.local.name : "",
    )
    .filter((name) => name !== "");
}

/** One value binding of an import statement: `{ imported as local }`, a default import, or `* as local`. */
export interface ImportBinding {
  readonly local: string;
  /** The exported name; `"default"` for a default import, `"*"` for a namespace import. */
  readonly imported: string;
}

function bindingOf(specifier: AstNode): ImportBinding | null {
  const local = isNode(specifier.local) && typeof specifier.local.name === "string" ? specifier.local.name : null;
  if (local === null || specifier.importKind === "type") return null;
  if (specifier.type === "ImportDefaultSpecifier") return { local, imported: "default" };
  if (specifier.type === "ImportNamespaceSpecifier") return { local, imported: "*" };
  const imported = specifier.imported;
  if (!isNode(imported)) return null;
  const name = imported.type === "Literal" ? imported.value : imported.name;
  return typeof name === "string" ? { local, imported: name } : null;
}

/**
 * The value bindings of one import statement with its module specifier, or `null` for anything that is not one
 * valid value import. The client module re-imports stores with it (decision 0261).
 *
 * @example
 * ```ts
 * importBindings('import { cart as c } from "../stores"');
 * // { source: "../stores", bindings: [{ local: "c", imported: "cart" }] }
 * ```
 */
export function importBindings(code: string): { source: string; bindings: ImportBinding[] } | null {
  const { program, problems } = run(code);
  const statement: unknown = program?.body[0];
  if (problems.length > 0 || !isNode(statement) || statement.type !== "ImportDeclaration") return null;
  if (statement.importKind === "type" || !isNode(statement.source)) return null;
  const source = statement.source.value;
  if (typeof source !== "string") return null;
  const specifiers = Array.isArray(statement.specifiers) ? (statement.specifiers as unknown[]) : [];
  const bindings = specifiers.filter(isNode).flatMap((specifier) => bindingOf(specifier) ?? []);
  return { source, bindings };
}
