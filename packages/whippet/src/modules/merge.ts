/**
 * How configs of layers, and module defaults, merge (decision 0433): plain objects merge key by key, the override
 * winning; every other value, arrays included, is replaced as a whole. Lists that combine (`modules`, the route
 * folders, `head`) are handled by name in `layers.ts` before this runs.
 */

/**
 * Whether a value is a plain object (`{}` or `Object.create(null)`), the only kind merged key by key. Class
 * instances, functions, arrays and dates are values.
 *
 * @example
 * ```ts
 * isPlainObject({ a: 1 }); // true
 * isPlainObject(new Date()); // false
 * ```
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Merges `override` onto `base`: plain objects key by key, recursively; anything else in `override` replaces the
 * value in `base`. A key set to `undefined` in `override` keeps `base`'s value. Neither input changes.
 *
 * @example
 * ```ts
 * mergeConfig({ session: { maxAge: "8h" }, i18n: { locales: ["en", "de"] } }, { i18n: { locales: ["fr"] } });
 * // { session: { maxAge: "8h" }, i18n: { locales: ["fr"] } }
 * ```
 */
export function mergeConfig<Value extends object>(base: Value, override: object): Value {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(base)) out[key] = value;
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    const current = out[key];
    out[key] = isPlainObject(current) && isPlainObject(value) ? mergeConfig(current, value) : value;
  }
  // Every key of `base` is kept and only values change, so the result still has `base`'s shape.
  return out as Value;
}
