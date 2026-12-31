/**
 * One piece of browser code (decisions 0260, 0261 and 0270): a handler, or an attribute, `show`, class toggle,
 * style property or text that mentions client state, a store or `pending`. The piece is rewritten so that every
 * name it uses without declaring it reads the client scope `$$s`:
 *
 * - client state `open` becomes `$$s.state.open`, a store `cart` becomes `$$s.stores.cart`;
 * - a server value becomes `$$s.cap("user.id")`, where `user.id` is the **exact path** used, captured as JSON
 *   while the server renders: the longest chain of property reads from the name, stopping before a method call
 *   and before a computed key that is not itself a plain server value. `edit(user.id)` captures the id, never
 *   `user`;
 * - calling an action, `save(a)`, becomes `$$s.call("save", [a])`, its arguments evaluated in the browser;
 * - `pending(save)` becomes `$$s.pending("save")`, and `false` in the copy the server evaluates.
 *
 * Every decision is made on the syntax tree after scope analysis, never on the text. Names the piece declares
 * itself, `$event` and globals stay as written.
 */
import type { DiagnosticCode } from "../diagnostics";
import type { NameKind } from "../live/names";
import type { Reference } from "../live/scope";
import { eachChild, isNode, type AstNode } from "../ts";

/** A name's kind where a piece is: a file-level kind, or `local` for template names (`@let`, `@for`, params). */
export type Kind = NameKind | "local";

/** A problem in a piece of browser code, with offsets into the piece. */
export interface BrowserProblem {
  readonly code: DiagnosticCode;
  readonly message: string;
  readonly start: number;
  readonly end: number;
  readonly suggestion?: string;
}

/** Where a piece is and what it may use. */
export interface BrowserContext {
  /** `handler` for `on:` (statements, `$event`), `value` for everything that computes a value. */
  readonly mode: "handler" | "value";
  /** The kind of a free name at the piece, template names first. */
  readonly kindOf: (name: string) => Kind | undefined;
  /** Actions of the component can be called and watched here: its own markup, not inside `@component`. */
  readonly actions: boolean;
  /** Client state is in scope: not inside `@component`, which is hoisted out of the component. */
  readonly client: boolean;
  /** The file has `@server`; without it `pending` is not a built-in. */
  readonly live: boolean;
  /** Names of `fetch` lines, which browser code reads but never assigns (decision 0500). */
  readonly fetches?: ReadonlySet<string>;
}

/** A piece rewritten for the browser. */
export interface BrowserPiece {
  /** The code with names read through `$$s`. */
  readonly code: string;
  /** The code the server evaluates for the first render, or `null` when it is the piece as written. */
  readonly server: string | null;
  /**
   * The server values the piece reads, each the exact path as written (`user.id`). The text is both the key the
   * browser reads with `$$s.cap(key)` and the code the server evaluates while rendering.
   */
  readonly captures: readonly string[];
  readonly problems: readonly BrowserProblem[];
  /** The piece awaits at its top level, so its function must be `async`. */
  readonly awaits: boolean;
}

interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** Nodes that only wrap the expression inside them. */
const WRAPPERS: ReadonlySet<string> = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSTypeAssertion",
  "ParenthesizedExpression",
  "ChainExpression",
]);

const FUNCTIONS: ReadonlySet<string> = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

/** Built-ins of `@server` that exist only on the server. */
const SERVER_ONLY: ReadonlySet<string> = new Set(["t", "fail", "dispatch", "redirect"]);

/** Kinds whose values the server has while rendering, so the browser gets them as captured JSON. */
const SERVER_VALUES: ReadonlySet<Kind> = new Set(["local", "prop", "state", "load", "import", "builtin"]);

interface Tree {
  readonly parents: Map<AstNode, AstNode>;
  /** Identifiers by start offset; a shorthand property's key and value share one, either will do. */
  readonly identifiers: Map<number, AstNode>;
  awaits: boolean;
}

function index(node: AstNode, tree: Tree, inFunction: boolean): void {
  if (node.type === "Identifier") tree.identifiers.set(node.start, node);
  if (node.type === "AwaitExpression" && !inFunction) tree.awaits = true;
  const nested = inFunction || FUNCTIONS.has(node.type);
  eachChild(node, (child) => {
    tree.parents.set(child, node);
    index(child, tree, nested);
  });
}

function only(value: unknown): AstNode | null {
  return isNode(value) ? value : null;
}

function list(value: unknown): AstNode[] {
  return Array.isArray(value) ? (value as unknown[]).filter(isNode) : [];
}

/** The call whose callee is exactly `node`, if any. */
function directCall(tree: Tree, node: AstNode): AstNode | null {
  const parent = tree.parents.get(node);
  return parent?.type === "CallExpression" && parent.callee === node ? parent : null;
}

interface Translation {
  readonly code: string;
  readonly cx: BrowserContext;
  readonly tree: Tree;
  readonly refs: ReadonlyMap<number, Reference>;
  readonly edits: Edit[];
  readonly server: Edit[];
  readonly captures: Set<string>;
  readonly problems: BrowserProblem[];
}

function problem(t: Translation, code: DiagnosticCode, ref: Reference, message: string, suggestion?: string): void {
  t.problems.push(
    suggestion === undefined
      ? { code, message, start: ref.start, end: ref.end }
      : { code, message, start: ref.start, end: ref.end, suggestion },
  );
}

/** A server value the browser may read inside a computed key: a literal, or a chain of plain server reads. */
function plainServer(t: Translation, node: AstNode): boolean {
  switch (node.type) {
    case "Literal":
      return true;
    case "Identifier": {
      const ref = t.refs.get(node.start);
      const kind = ref === undefined ? undefined : t.cx.kindOf(ref.name);
      return ref?.write === null && !ref.called && kind !== undefined && SERVER_VALUES.has(kind);
    }
    case "MemberExpression": {
      const object = only(node.object);
      const property = only(node.property);
      if (object === null || property === null || !plainServer(t, object)) return false;
      return node.computed !== true || plainServer(t, property);
    }
    default:
      return false;
  }
}

/**
 * The node whose source is the exact path read from the identifier: up through property reads and wrappers,
 * stopping before a method call (the method runs in the browser on the captured value) and before a computed
 * key that is not a plain server value.
 */
function capturedNode(t: Translation, identifier: AstNode): AstNode {
  let node = identifier;
  for (;;) {
    const parent = t.tree.parents.get(node);
    if (parent === undefined) return node;
    if (WRAPPERS.has(parent.type) && parent.expression === node) {
      node = parent;
      continue;
    }
    if (parent.type !== "MemberExpression" || parent.object !== node) return node;
    const above = t.tree.parents.get(parent);
    if ((above?.type === "CallExpression" || above?.type === "NewExpression") && above.callee === parent) return node;
    const property = only(parent.property);
    if (parent.computed === true && (property === null || !plainServer(t, property))) return node;
    node = parent;
  }
}

function replaceName(t: Translation, ref: Reference, text: string): void {
  t.edits.push({ start: ref.start, end: ref.end, text: ref.shorthand ? `${ref.name}: ${text}` : text });
}

function capture(t: Translation, ref: Reference): number {
  const identifier = t.tree.identifiers.get(ref.start);
  const node = identifier === undefined || ref.shorthand ? null : capturedNode(t, identifier);
  const start = node?.start ?? ref.start;
  const end = node?.end ?? ref.end;
  const key = t.code.slice(start, end);
  t.captures.add(key);
  const text = `$$s.cap(${JSON.stringify(key)})`;
  t.edits.push({ start, end, text: ref.shorthand ? `${ref.name}: ${text}` : text });
  return end;
}

const CHANGE_IN_HANDLER =
  "Handlers run in the browser. Change it in an action and call the action: `on:click={next()}`.";

/** Writes to a name in browser code; returns true when reported. */
function checkWrite(t: Translation, ref: Reference, kind: Kind | undefined): boolean {
  if (ref.write === null) return false;
  const handler = t.cx.mode === "handler";
  const where = handler ? "in a handler" : "in the markup";
  switch (kind) {
    case "local":
      problem(
        t,
        "WHIP3009",
        ref,
        `\`${ref.name}\` is a value of the server render: ${handler ? "a handler" : "the markup"} cannot change it.`,
      );
      return true;
    case "state":
      problem(
        t,
        "WHIP3009",
        ref,
        `\`${ref.name}\` is server state: it can only change in an action, not ${where}.`,
        handler ? CHANGE_IN_HANDLER : "Change it in an `action` instead.",
      );
      return true;
    case "load":
      problem(
        t,
        "WHIP3009",
        ref,
        `\`${ref.name}\` is a load: it is computed again before every render and cannot be changed.`,
        handler ? CHANGE_IN_HANDLER : undefined,
      );
      return true;
    case "prop":
      problem(
        t,
        "WHIP3009",
        ref,
        `\`${ref.name}\` is a prop: it cannot be changed.`,
        handler ? CHANGE_IN_HANDLER : undefined,
      );
      return true;
    case "import":
      problem(t, "WHIP3009", ref, `\`${ref.name}\` is an import: browser code cannot change it.`);
      return true;
    case "store":
      if (ref.write === "assign") {
        problem(
          t,
          "WHIP3009",
          ref,
          `\`${ref.name}\` is a store: change its fields, not the store itself.`,
          `Write \`${ref.name}.field = value\`.`,
        );
        return true;
      }
      return !handler && clientWriteInValue(t, ref);
    case "client":
      if (ref.write === "assign" && t.cx.fetches?.has(ref.name) === true) {
        problem(
          t,
          "WHIP3009",
          ref,
          `\`${ref.name}\` is the result of a \`fetch\` line: the runtime fills it, so it cannot be assigned.`,
          `Change what its URL reads, or call \`${ref.name}.refresh()\` to load it again.`,
        );
        return true;
      }
      return !handler && clientWriteInValue(t, ref);
    default:
      return false;
  }
}

function clientWriteInValue(t: Translation, ref: Reference): boolean {
  problem(
    t,
    "WHIP3009",
    ref,
    `\`${ref.name}\` changes here, but this expression computes a value, and runs again whenever what it reads changes.`,
    "Change it in an event handler, as in `on:click={open = false}`.",
  );
  return true;
}

function actionCall(t: Translation, ref: Reference): void {
  const identifier = t.tree.identifiers.get(ref.start);
  const call = identifier === undefined ? null : directCall(t.tree, identifier);
  if (call === null) {
    problem(
      t,
      "WHIP3013",
      ref,
      `\`${ref.name}\` is an action: browser code can only call it.`,
      `Call it from an event handler, as in \`on:click={${ref.name}()}\`.`,
    );
    return;
  }
  if (t.cx.mode !== "handler") {
    problem(
      t,
      "WHIP3013",
      ref,
      `\`${ref.name}\` is an action: only event handlers can call it, not an expression that computes a value.`,
      `Call it from an event handler, as in \`on:click={${ref.name}()}\`.`,
    );
    return;
  }
  if (!t.cx.actions) {
    problem(t, "WHIP3013", ref, `\`${ref.name}\` is not available inside \`@component\`: it has no actions.`);
    return;
  }
  const args = list(call.arguments);
  const first = args[0];
  const last = args[args.length - 1];
  const head = `$$s.call(${JSON.stringify(ref.name)}, [`;
  if (first === undefined || last === undefined) {
    t.edits.push({ start: call.start, end: call.end, text: `${head}])` });
    return;
  }
  t.edits.push({ start: call.start, end: first.start, text: head });
  t.edits.push({ start: last.end, end: call.end, text: "])" });
}

/**
 * `pending()`, `pending(action)` or `pending(action, ...args)` (decision 0531); returns where the references the
 * rewrite already covers end, or -1. The arguments after the action are ordinary browser code (captured server
 * values, client state), so they are translated like any other reference.
 */
function pendingCall(t: Translation, ref: Reference): number {
  const identifier = t.tree.identifiers.get(ref.start);
  const call = identifier === undefined ? null : directCall(t.tree, identifier);
  if (!t.cx.live) {
    problem(t, "WHIP3013", ref, "`pending()` is only available in live components, which have `@server`.");
    return -1;
  }
  if (!t.cx.actions) {
    problem(t, "WHIP3013", ref, "`pending()` is not available inside `@component`: it has no actions.");
    return -1;
  }
  const args = call === null ? [] : list(call.arguments);
  const first = args[0];
  const valid = first === undefined || first.type === "Identifier";
  if (call === null || !valid) {
    problem(
      t,
      "WHIP3012",
      ref,
      "`pending()` takes the name of one action and optionally its arguments, or nothing for any action.",
    );
    return -1;
  }
  const action = first === undefined ? null : String(first.name);
  if (action !== null && t.cx.kindOf(action) !== "action") {
    t.problems.push({
      code: "WHIP3012",
      message: `\`${action}\` is not an action of this component.`,
      start: first?.start ?? ref.start,
      end: first?.end ?? ref.end,
      suggestion: "Declare it with `action` in `@server`.",
    });
    return -1;
  }
  // The first render happens while no action runs.
  t.server.push({ start: call.start, end: call.end, text: "false" });
  const second = args[1];
  const last = args[args.length - 1];
  if (action !== null && second !== undefined && last !== undefined) {
    // `pending(toggle, todo.id)`: true while a call of `toggle` whose first argument equals `todo.id` waits.
    t.edits.push({ start: call.start, end: second.start, text: `$$s.pending(${JSON.stringify(action)}, [` });
    t.edits.push({ start: last.end, end: call.end, text: "])" });
    return first?.end ?? call.end;
  }
  t.edits.push({
    start: call.start,
    end: call.end,
    text: `$$s.pending(${action === null ? "" : JSON.stringify(action)})`,
  });
  return call.end;
}

function serverOnly(t: Translation, ref: Reference, kind: Kind): number {
  if (ref.called && kind === "import") {
    problem(
      t,
      "WHIP3010",
      ref,
      t.cx.mode === "handler"
        ? `\`${ref.name}\` is imported, so it exists only on the server; handlers run in the browser.`
        : `\`${ref.name}\` is imported, so it exists only on the server, but this expression runs in the browser because it uses client state.`,
      t.cx.mode === "handler"
        ? "Call it in an action, and call the action from the handler."
        : "Compute the server part in a `@let` or a load, and use that value here.",
    );
    return -1;
  }
  if (kind === "builtin" && SERVER_ONLY.has(ref.name)) {
    problem(t, "WHIP3013", ref, `\`${ref.name}\` exists only on the server, and this code runs in the browser.`);
    return -1;
  }
  const identifier = t.tree.identifiers.get(ref.start);
  if (identifier !== undefined && directCall(t.tree, identifier) !== null) {
    problem(
      t,
      "WHIP3013",
      ref,
      `\`${ref.name}\` is a value of the server render, and the browser receives only its JSON: it cannot call it.`,
      "Call it on the server, in a `@let`, and use the result here.",
    );
    return -1;
  }
  return capture(t, ref);
}

/**
 * `dispatch(name, detail)` in a handler: sends a bubbling event from the component's root, which handlers on the
 * component's call receive (decision 0671). On the server, in an action, it is the live component's own `dispatch`.
 */
function browserDispatch(t: Translation, ref: Reference): number {
  replaceName(t, ref, "$$s.dispatch");
  return -1;
}

function translateRef(t: Translation, ref: Reference): number {
  const kind = t.cx.kindOf(ref.name);
  if (checkWrite(t, ref, kind)) return -1;
  switch (kind) {
    case "client":
      if (!t.cx.client) {
        problem(
          t,
          "WHIP3013",
          ref,
          `\`${ref.name}\` is client state of the component, which is not in scope inside \`@component\`.`,
          "Pass the value as a parameter, or move this markup into the component's own markup.",
        );
        return -1;
      }
      replaceName(t, ref, `$$s.state.${ref.name}`);
      return -1;
    case "store":
      replaceName(t, ref, `$$s.stores.${ref.name}`);
      return -1;
    case "action":
      actionCall(t, ref);
      return -1;
    case "builtin":
      if (ref.name === "dispatch" && t.cx.mode === "handler") return browserDispatch(t, ref);
      return ref.name === "pending" ? pendingCall(t, ref) : serverOnly(t, ref, kind);
    case undefined:
      if (ref.name === "pending" && !t.cx.live) return pendingCall(t, ref);
      if (ref.name === "dispatch" && t.cx.mode === "handler") return browserDispatch(t, ref);
      if (ref.name === "$event" && t.cx.mode !== "handler") {
        problem(t, "WHIP3013", ref, "`$event` exists only in event handlers (`on:...`).");
      }
      return -1;
    default:
      return serverOnly(t, ref, kind);
  }
}

function apply(code: string, edits: readonly Edit[]): string {
  let out = "";
  let at = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    out += code.slice(at, edit.start) + edit.text;
    at = edit.end;
  }
  return out + code.slice(at);
}

/**
 * Rewrites one piece of browser code for the client scope and collects the server values it captures.
 * `refs` are the piece's free references from {@link freeReferences}; `tree` is its syntax tree.
 *
 * @example
 * ```ts
 * const tree = parseCode("confirming === user.id", "expression")!;
 * browserPiece("confirming === user.id", tree, freeReferences(tree), cx).code;
 * // '$$s.state.confirming === $$s.cap("user.id")'
 * ```
 */
export function browserPiece(
  code: string,
  tree: AstNode,
  refs: readonly Reference[],
  cx: BrowserContext,
): BrowserPiece {
  const indexed: Tree = { parents: new Map(), identifiers: new Map(), awaits: false };
  index(tree, indexed, false);
  const t: Translation = {
    code,
    cx,
    tree: indexed,
    refs: new Map(refs.map((ref) => [ref.start, ref])),
    edits: [],
    server: [],
    captures: new Set(),
    problems: [],
  };
  // A name inside a captured path or a replaced `pending()` call is part of that replacement already.
  let covered = -1;
  for (const ref of refs) {
    if (ref.start < covered) continue;
    covered = Math.max(covered, translateRef(t, ref));
  }
  return {
    code: apply(code, t.edits),
    server: t.server.length === 0 ? null : apply(code, t.server),
    captures: [...t.captures],
    problems: t.problems,
    awaits: indexed.awaits,
  };
}

/**
 * Whether a piece runs in the browser although it is not a handler: it mentions client state, a store or the
 * `pending` built-in (brief, "How the compiler decides where code runs", rule 1).
 *
 * @example
 * ```ts
 * isBrowserCode(freeReferences(tree), kindOf); // true for `confirming === user.id`
 * ```
 */
export function isBrowserCode(refs: readonly Reference[], kindOf: (name: string) => Kind | undefined): boolean {
  return refs.some((ref) => {
    const kind = kindOf(ref.name);
    return kind === "client" || kind === "store" || (ref.name === "pending" && kind === "builtin");
  });
}
