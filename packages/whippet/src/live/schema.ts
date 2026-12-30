/**
 * Checks values against the `t` schemas of state and action parameters. Validators are built once per schema.
 * No coercion and no defaults: what the browser sends must already have the declared type.
 */
import { getSchemaValidator, type TSchema } from "elysia";

type Validator = ReturnType<typeof getSchemaValidator<TSchema>>;

const validators = new WeakMap<TSchema, Validator>();

/**
 * Whether `value` matches `schema` exactly (extra object properties are refused too).
 *
 * @example
 * ```ts
 * matches(t.String({ maxLength: 200 }), "Buy milk"); // true
 * matches(t.Number(), "1"); // false
 * ```
 */
export function matches(schema: TSchema, value: unknown): boolean {
  let validator = validators.get(schema);
  if (validator === undefined) {
    validator = getSchemaValidator(schema, { additionalProperties: false });
    validators.set(schema, validator);
  }
  return validator.Check(value);
}

/** TypeBox marks every schema with its kind under this registered symbol. */
const KIND = Symbol.for("TypeBox.Kind");

/**
 * The schema of property `key` when `schema` is an object schema that declares it, otherwise `undefined`.
 * Only declared properties count, so `__proto__` or `constructor` are never found.
 *
 * @example
 * ```ts
 * propertySchema(t.Object({ name: t.String() }), "name"); // the t.String() schema
 * propertySchema(t.String(), "length"); // undefined
 * ```
 */
export function propertySchema(schema: TSchema, key: string): TSchema | undefined {
  if (Reflect.get(schema, KIND) !== "Object") return undefined;
  const properties: unknown = Reflect.get(schema, "properties");
  if (typeof properties !== "object" || properties === null || !Object.hasOwn(properties, key)) return undefined;
  const found: unknown = Reflect.get(properties, key);
  // An object schema's properties are schemas.
  return found as TSchema;
}
