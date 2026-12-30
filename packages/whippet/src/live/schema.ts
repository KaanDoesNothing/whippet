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
 * The one object schema of a union whose other members are `null` or `undefined`, such as
 * `t.Nullable(t.Object(...))`: a bound path walks into it while the value is an object (decision 0321).
 */
function objectOf(schema: TSchema): TSchema | undefined {
  const kind: unknown = Reflect.get(schema, KIND);
  if (kind === "Object") return schema;
  if (kind !== "Union") return undefined;
  const members: unknown = Reflect.get(schema, "anyOf");
  if (!Array.isArray(members)) return undefined;
  // A union's members are schemas.
  const list = members as TSchema[];
  const objects = list.filter((member) => Reflect.get(member, KIND) === "Object");
  const empty = list.every(
    (member) => objects.includes(member) || ["Null", "Undefined"].includes(String(Reflect.get(member, KIND))),
  );
  return objects.length === 1 && empty ? objects[0] : undefined;
}

/**
 * The schema of property `key` when `schema` is an object schema that declares it, or a nullable one, otherwise
 * `undefined`. Only declared properties count, so `__proto__` or `constructor` are never found.
 *
 * @example
 * ```ts
 * propertySchema(t.Object({ name: t.String() }), "name"); // the t.String() schema
 * propertySchema(t.Nullable(t.Object({ name: t.String() })), "name"); // the t.String() schema
 * propertySchema(t.String(), "length"); // undefined
 * ```
 */
export function propertySchema(nullable: TSchema, key: string): TSchema | undefined {
  const schema = objectOf(nullable);
  if (schema === undefined) return undefined;
  const properties: unknown = Reflect.get(schema, "properties");
  if (typeof properties !== "object" || properties === null || !Object.hasOwn(properties, key)) return undefined;
  const found: unknown = Reflect.get(properties, key);
  // An object schema's properties are schemas.
  return found as TSchema;
}
