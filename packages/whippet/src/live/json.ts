/**
 * Props and state travel in the snapshot as JSON. A value JSON would change on the way (a `Date` becomes a
 * string, a function or `undefined` in an array disappears, a `Map` becomes `{}`) would make the first render
 * differ from every later one, so it is refused with the path of the value instead.
 */

/**
 * Throws a `TypeError` naming `where` and the path of the first value that is not plain JSON: `null`, booleans,
 * finite numbers, strings, arrays and plain objects. `undefined` object properties are allowed (JSON drops
 * them, as optional props expect).
 *
 * @example
 * ```ts
 * assertJson({ when: new Date() }, "Counter state"); // TypeError: Counter state.when is a Date ...
 * ```
 */
export function assertJson(value: unknown, where: string): void {
  check(value, where, new Set());
}

function check(value: unknown, path: string, seen: Set<object>): void {
  if (value === null || typeof value === "boolean" || typeof value === "string") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) refuse(path, `is ${String(value)}`);
    return;
  }
  if (typeof value !== "object") refuse(path, `is a ${typeof value}`);
  if (seen.has(value)) refuse(path, "refers to itself");
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item: unknown, index) => {
      check(item, `${path}[${index.toString()}]`, seen);
    });
  } else {
    // getPrototypeOf is typed `any`; a prototype is always an object or null.
    const prototype = Object.getPrototypeOf(value) as object | null;
    if (prototype !== null && prototype !== Object.prototype) {
      const tag = Object.prototype.toString.call(value).slice(8, -1);
      refuse(path, `is a ${tag === "Object" ? "class instance" : tag}`);
    }
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) check(item, `${path}.${key}`, seen);
    }
  }
  seen.delete(value);
}

function refuse(path: string, problem: string): never {
  throw new TypeError(
    `${path} ${problem}, which a snapshot cannot hold: props and state of a live component must be JSON ` +
      `(null, booleans, numbers, strings, arrays and plain objects). Convert it first, for example a Date to an ISO string.`,
  );
}

/**
 * A deep copy through JSON, so the first render sees exactly what later renders decode from the snapshot.
 *
 * @example
 * ```ts
 * jsonCopy({ a: 1, b: undefined }); // { a: 1 }
 * ```
 */
export function jsonCopy<T>(value: T): T {
  // JSON.parse is typed `any`; after assertJson the value survives a round trip with the same shape.
  return JSON.parse(JSON.stringify(value)) as T;
}
