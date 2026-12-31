/**
 * Handlers and bindings written on a component call (decision 0671), and the owner of browser code in content a
 * component receives (decision 0672).
 *
 * An element's `data-w-on` entries run in the nearest browser root around it: a client component
 * (`data-w-client`) or a live component (`data-whippet`). A handler written on a call, `Select(on:valuechange={...})`,
 * travels in the callee's rest prop to an element of the callee; content passed to a component is rendered inside
 * it. When the callee has a root of its own, those elements sit one root deeper than the code that wrote them, so
 * they say how many roots to skip: `up` on a forwarded entry, `data-w-up` on an element of passed content. The
 * render tracks `depth`, the number of roots around the current position, to count them.
 */
import { json } from "./json";

/** One `data-w-on` entry as the compiler writes it: `{ event, modifiers, fn }`, `{ ..., action, args }` or `{ ..., bind }`. */
export type HandlerEntry = Readonly<Record<string, unknown>>;

/**
 * The handlers of a component call, waiting for the element the callee's rest prop lands on. `depth` is the depth
 * of the caller's root, so the element can say how many roots lie between it and the caller.
 *
 * @example
 * ```ts
 * new Forward([{ event: "valuechange", modifiers: [], fn: 2 }], 1);
 * ```
 */
export class Forward {
  constructor(
    readonly entries: readonly HandlerEntry[],
    readonly depth: number,
  ) {}
}

/**
 * The handlers of a component call, for its rest prop. The compiler writes it with the caller's depth.
 *
 * @example
 * ```ts
 * forward([{ event: "openchange", modifiers: [], bind: "open" }], $$d); // passed as the call's "data-w-on" prop
 * ```
 */
export function forward(entries: readonly HandlerEntry[], depth: number): Forward {
  return new Forward(entries, depth);
}

/**
 * The entries of `value` placed at `depth`: forwarded entries get `up`, the roots between them and their caller;
 * a `data-w-on` string (the element's own JSON) is read back. Anything else adds nothing.
 *
 * @example
 * ```ts
 * placedEntries(forward([{ event: "click", modifiers: [], fn: 0 }], 1), 2); // [{ ..., up: 1 }]
 * ```
 */
export function placedEntries(value: unknown, depth: number): HandlerEntry[] {
  if (value instanceof Forward) {
    const up = depth - value.depth;
    return up > 0 ? value.entries.map((entry) => ({ ...entry, up })) : [...value.entries];
  }
  if (typeof value !== "string") return [];
  try {
    const data: unknown = JSON.parse(value);
    return Array.isArray(data) ? data.filter((entry): entry is HandlerEntry => typeof entry === "object") : [];
  } catch {
    return [];
  }
}

/**
 * `data-w-up` of an element in content rendered `up` roots deeper than its author: the number, or `null` to leave
 * the attribute out at the author's own depth.
 *
 * @example
 * ```ts
 * up(1); // 1
 * up(0); // null
 * ```
 */
export function up(roots: number): number | null {
  return roots > 0 ? roots : null;
}

/** Runtime attributes whose values join when a spread brings more of them (decision 0671). */
const RUNTIME: ReadonlySet<string> = new Set(["data-w-on", "data-w-bind", "data-w-cap"]);

function isRuntime(lower: string): lower is "data-w-on" | "data-w-bind" | "data-w-cap" {
  return RUNTIME.has(lower);
}

/**
 * How an element with a spread writes a runtime attribute: `lower` is the name in lower case, `before` the
 * element's entry of that name so far. Returns the joined value, or `undefined` to follow the usual rules.
 */
export type JoinRuntime = (
  lower: string,
  before: readonly [string, unknown] | undefined,
  next: unknown,
  depth: number,
) => string | undefined;

/**
 * Joins a runtime attribute the element already has, or a forwarded one, with the next value (decision 0671),
 * for `spreadAttrs`. Any other attribute gets `undefined`.
 *
 * @example
 * ```ts
 * joinRuntime("data-w-bind", ["data-w-bind", "value:a"], "value:b", 0); // "value:a value:b"
 * joinRuntime("title", undefined, "Hi", 0); // undefined
 * ```
 */
export const joinRuntime: JoinRuntime = (lower, before, next, depth) =>
  isRuntime(lower) && (before !== undefined || next instanceof Forward)
    ? mergeRuntime(lower, before?.[1], next, depth)
    : undefined;

/**
 * Merges the runtime attributes a spread may bring onto an element that has its own: `data-w-on` lists join,
 * `data-w-bind` lists join, `data-w-cap` objects merge. Returns the merged value, as text.
 *
 * @example
 * ```ts
 * mergeRuntime("data-w-bind", "value:a", "value:b"); // "value:a value:b"
 * ```
 */
export function mergeRuntime(
  name: "data-w-on" | "data-w-bind" | "data-w-cap",
  before: unknown,
  next: unknown,
  depth = 0,
): string {
  if (name === "data-w-bind") return [before, next].filter((part) => typeof part === "string" && part !== "").join(" ");
  if (name === "data-w-on") return json([...placedEntries(before, depth), ...placedEntries(next, depth)]);
  return json({ ...objectOf(before), ...objectOf(next) });
}

function objectOf(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") return {};
  try {
    const data: unknown = JSON.parse(value);
    return typeof data === "object" && data !== null && !Array.isArray(data) ? { ...data } : {};
  } catch {
    return {};
  }
}
