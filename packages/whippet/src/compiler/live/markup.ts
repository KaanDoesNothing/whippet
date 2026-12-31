/**
 * The markup forms a live component compiles to runtime attributes (decisions 0170 and 0171), recognised on the
 * syntax tree: a handler that calls one action, `pending(action)` as a whole attribute value, and a binding
 * target. Analysis uses them to accept or reject markup; code generation uses them to write `data-w-*`.
 */
import type { Code } from "../ast";
import { isNode, parseCode, type AstNode } from "../ts";

/** A handler that calls one action: its name and the source of each argument, as offsets into the handler. */
export interface ActionCall {
  readonly action: string;
  /** The callee's offsets in the handler code. */
  readonly start: number;
  readonly end: number;
  readonly args: readonly { readonly start: number; readonly end: number }[];
}

function only(value: unknown): AstNode | null {
  return isNode(value) ? value : null;
}

function list(value: unknown): AstNode[] {
  return Array.isArray(value) ? (value as unknown[]).filter(isNode) : [];
}

/**
 * The action call a handler consists of, or `null` when it does anything else: `save()`, `edit(user.id)`;
 * not `save(); close()`, `save?.()`, `obj.save()`, `save(...ids)`.
 *
 * @example
 * ```ts
 * actionCall(code("edit(user.id)"))?.args; // [{ start: 5, end: 12 }]
 * ```
 */
export function actionCall(handler: Code): ActionCall | null {
  const block = parseCode(handler.code, "statements");
  const statements = block === null ? [] : list(block.body);
  const statement = statements[0];
  if (statements.length !== 1 || statement?.type !== "ExpressionStatement") return null;
  const call = only(statement.expression);
  const callee = call === null ? null : only(call.callee);
  if (call?.type !== "CallExpression" || call.optional === true || callee?.type !== "Identifier") return null;
  const args = list(call.arguments);
  if (args.some((arg) => arg.type === "SpreadElement")) return null;
  return {
    action: typeof callee.name === "string" ? callee.name : "",
    start: callee.start,
    end: callee.end,
    args: args.map((arg) => ({ start: arg.start, end: arg.end })),
  };
}

/** A whole-value `pending()` or `pending(name)`, with the argument's name and offsets when there is one. */
export interface PendingCall {
  readonly action: { readonly name: string; readonly start: number; readonly end: number } | null;
  /** True when the argument is something other than one plain name. */
  readonly invalid: boolean;
}

/**
 * Whether an attribute value is exactly a call of `pending`, which the browser runtime keeps up to date.
 *
 * @example
 * ```ts
 * pendingCall(code("pending(save)")); // { action: { name: "save", start: 8, end: 12 }, invalid: false }
 * pendingCall(code("pending(save) || busy")); // null
 * ```
 */
export function pendingCall(value: Code): PendingCall | null {
  if (!value.code.includes("pending")) return null;
  const node = parseCode(value.code, "expression");
  const callee = node === null ? null : only(node.callee);
  if (node?.type !== "CallExpression" || node.optional === true || callee?.type !== "Identifier") return null;
  if (callee.name !== "pending") return null;
  const args = list(node.arguments);
  const first = args[0];
  if (first === undefined) return { action: null, invalid: false };
  // `pending(toggle, todo.id)` asks about one call (decision 0531): browser code, not the `data-w-pending` form.
  if (args.length > 1) return null;
  if (first.type !== "Identifier" || typeof first.name !== "string") {
    return { action: null, invalid: true };
  }
  return { action: { name: first.name, start: first.start, end: first.end }, invalid: false };
}

/**
 * The path a binding writes to: `q` is `["q"]`, `form.name` is `["form", "name"]`. `null` for anything else,
 * such as `form[key]`, `form?.name` or `getForm().name`.
 *
 * @example
 * ```ts
 * bindingPath(code("form.email")); // ["form", "email"]
 * ```
 */
export function bindingPath(target: Code): string[] | null {
  const node = parseCode(target.code, "expression");
  const path: string[] = [];
  let at = node;
  while (at?.type === "MemberExpression") {
    const property = only(at.property);
    if (at.computed === true || at.optional === true || property?.type !== "Identifier") return null;
    path.unshift(typeof property.name === "string" ? property.name : "");
    at = only(at.object);
  }
  if (at?.type !== "Identifier" || typeof at.name !== "string") return null;
  path.unshift(at.name);
  return path;
}
