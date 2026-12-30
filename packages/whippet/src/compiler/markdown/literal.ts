/**
 * Writes frontmatter values as JavaScript source for the compiled module's `frontmatter` export.
 *
 * JSON is not enough: YAML allows `.inf` and `.nan`, and a value may be a `Date`. Keys that would change an
 * object's prototype (`__proto__`) are written as computed keys, so the data stays plain data.
 */

/** Thrown for a value that cannot be written as a literal, such as a mapping that contains itself. */
export class LiteralError extends Error {}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function key(name: string): string {
  if (name === "__proto__") return `["__proto__"]`;
  return IDENTIFIER.test(name) ? name : JSON.stringify(name);
}

function number(value: number): string {
  if (Number.isNaN(value)) return "NaN";
  if (value === Number.POSITIVE_INFINITY) return "Infinity";
  if (value === Number.NEGATIVE_INFINITY) return "-Infinity";
  return Object.is(value, -0) ? "-0" : String(value);
}

/**
 * JavaScript source that evaluates to a copy of `value`. Throws {@link LiteralError} for cycles and for values
 * YAML cannot produce, such as functions.
 *
 * @example
 * ```ts
 * literal({ title: "Hi", tags: ["a"], n: Infinity }); // '{ title: "Hi", tags: ["a"], n: Infinity }'
 * ```
 */
export function literal(value: unknown, seen: ReadonlySet<object> = new Set()): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "number":
      return number(value);
    case "boolean":
      return String(value);
    case "object":
      break;
    default:
      throw new LiteralError(`a ${typeof value} value is not supported`);
  }
  if (value instanceof Date) return `new Date(${JSON.stringify(value.toISOString())})`;
  if (seen.has(value)) throw new LiteralError("an alias refers to a mapping or list that contains it");
  const inner = new Set(seen).add(value);
  if (Array.isArray(value)) {
    return `[${value.map((item: unknown) => literal(item, inner)).join(", ")}]`;
  }
  const entries = Object.entries(value).map(([name, item]) => `${key(name)}: ${literal(item, inner)}`);
  return entries.length === 0 ? "{}" : `{ ${entries.join(", ")} }`;
}
