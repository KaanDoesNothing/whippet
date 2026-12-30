/**
 * Applies `bind:` values from an action request to the state of a snapshot (decision 0182). Only a path the
 * template binds is accepted (decision 0320); it must be state with a `t` schema, and a dotted path may only walk
 * into properties its object schema declares. The whole state value is validated against its schema after the
 * change.
 */
import { propertySchema, matches } from "./schema";
import type { LiveDefinition } from "./types";
import type { TSchema } from "elysia";

/**
 * The outcome of {@link applyBindings}: the new state, or why the request is refused.
 *
 * @example
 * ```ts
 * const result: BindingResult = { ok: false, status: 400, message: "..." };
 * ```
 */
export type BindingResult =
  | { readonly ok: true; readonly state: Record<string, unknown> }
  | { readonly ok: false; readonly status: 400 | 422; readonly message: string };

const SEGMENT = /^[A-Za-z_$][\w$]*$/;
/** Never valid segments, whatever a schema declares: they reach object internals. */
const RESERVED = new Set(["__proto__", "constructor", "prototype"]);

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The schema at `segments`, or `null` when the path is not a bindable one. */
function schemaOf(definition: LiveDefinition, segments: readonly string[]): TSchema | null {
  const [root, ...rest] = segments;
  if (root === undefined || !Object.hasOwn(definition.state, root)) return null;
  let schema = definition.state[root] ?? null;
  for (const segment of rest) {
    if (schema === null) return null;
    schema = propertySchema(schema, segment) ?? null;
  }
  return schema;
}

/**
 * Returns a copy of `state` with every binding applied, or a refusal. `state` itself is never changed.
 *
 * @example
 * ```ts
 * applyBindings(live, { q: "" }, { q: "ada" }); // { ok: true, state: { q: "ada" } }
 * applyBindings(live, { q: "" }, { "q.__proto__": 1 }); // { ok: false, status: 400, ... }
 * ```
 */
export function applyBindings(
  definition: LiveDefinition,
  state: Readonly<Record<string, unknown>>,
  bindings: unknown,
): BindingResult {
  if (bindings === undefined) return { ok: true, state: { ...state } };
  if (!isPlainRecord(bindings)) return { ok: false, status: 400, message: "`bindings` must be an object." };
  // JSON.parse is typed `any`; the snapshot's state is JSON, and a deep copy keeps the old state untouched.
  const next = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
  const roots = new Set<string>();
  for (const [path, value] of Object.entries(bindings)) {
    const segments = path.split(".");
    if (segments.some((segment) => !SEGMENT.test(segment) || RESERVED.has(segment))) {
      return { ok: false, status: 400, message: `Binding ${JSON.stringify(path)} is not a valid path.` };
    }
    if (!definition.bindings.includes(path)) {
      return { ok: false, status: 400, message: `Binding ${JSON.stringify(path)} is not bound in the template.` };
    }
    if (schemaOf(definition, segments) === null) {
      return { ok: false, status: 400, message: `Binding ${JSON.stringify(path)} is not schema-backed state.` };
    }
    let target = next;
    for (const segment of segments.slice(0, -1)) {
      const inner = Object.hasOwn(target, segment) ? target[segment] : undefined;
      if (!isPlainRecord(inner)) {
        return { ok: false, status: 422, message: `Binding ${JSON.stringify(path)} goes through a missing object.` };
      }
      target = inner;
    }
    // The last segment matched SEGMENT and is not reserved, so this sets an own data property.
    target[segments[segments.length - 1] ?? ""] = value;
    roots.add(segments[0] ?? "");
  }
  for (const root of roots) {
    const schema = definition.state[root];
    if (schema && !matches(schema, next[root])) {
      return { ok: false, status: 422, message: `Bound value of ${JSON.stringify(root)} does not match its schema.` };
    }
  }
  return { ok: true, state: next };
}
