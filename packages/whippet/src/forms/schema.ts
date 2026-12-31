/**
 * What a form field's `t` schema asks for, read once per field (decision 0450): its kind, its limits, and whether
 * it may be left out. Form posts send strings, so {@link coerce} turns each into what the schema expects before the
 * schema checks it, and the messages (messages.ts) describe the limits in words.
 */
import type { TSchema } from "elysia";
import { uploadOptions, type UploadOptions } from "./upload";

/** TypeBox marks `t.Optional(...)` with this symbol; `Symbol.for` returns TypeBox's own. */
const OPTIONAL = Symbol.for("TypeBox.Optional");

/**
 * The shape of one field, as forms handle it.
 *
 * @example
 * ```ts
 * describeField(t.String({ maxLength: 100 })).kind; // "string"
 * ```
 */
export type FieldKind = "string" | "number" | "boolean" | "choice" | "array" | "upload" | "other";

/**
 * One field of a form schema.
 *
 * @example
 * ```ts
 * const field: Field = describeField(t.Integer({ minimum: 18 }));
 * field.kind; // "number"
 * ```
 */
export interface Field {
  readonly kind: FieldKind;
  readonly schema: TSchema;
  readonly optional: boolean;
  readonly integer: boolean;
  /** The allowed values of a `t.Literal`, `t.UnionEnum` or a union of literals. */
  readonly choices: readonly (string | number | boolean)[];
  /** The element of a `t.Array`. */
  readonly items: Field | null;
  /** The limits of an `upload()` field. */
  readonly upload: UploadOptions | null;
}

type Literal = string | number | boolean;

const isLiteral = (value: unknown): value is Literal =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean";

/** The constants of a literal, an enum, or a union whose every branch is a literal. */
function choicesOf(schema: TSchema): Literal[] {
  if (isLiteral(schema.const)) return [schema.const];
  if (Array.isArray(schema.enum)) return schema.enum.filter(isLiteral);
  const branches: unknown = schema.anyOf;
  if (!Array.isArray(branches)) return [];
  const values = branches.map((branch: unknown) =>
    typeof branch === "object" && branch !== null && "const" in branch ? branch.const : undefined,
  );
  return values.every(isLiteral) ? values : [];
}

/**
 * Reads one property schema of a form.
 *
 * @example
 * ```ts
 * describeField(t.Optional(t.String())).optional; // true
 * ```
 */
export function describeField(schema: TSchema): Field {
  const optional = OPTIONAL in schema;
  const upload = uploadOptions(schema);
  const base = { schema, optional, integer: false, choices: [], items: null, upload: null };
  if (upload !== null) return { ...base, kind: "upload", upload };
  const choices = choicesOf(schema);
  if (choices.length > 0) return { ...base, kind: "choice", choices };
  // Elysia's `t.Integer()` and `t.Numeric()` are a union of a numeric string and a number; forms convert strings
  // themselves, so the number branch is the field. The limits are on the outer schema too.
  const branches: unknown = schema.anyOf;
  if (Array.isArray(branches)) {
    const list: readonly unknown[] = branches;
    const number = list.find(
      (branch) =>
        typeof branch === "object" &&
        branch !== null &&
        "type" in branch &&
        /^(number|integer)$/.test(String(branch.type)),
    );
    // Found among the schema's own branches, which are schemas.
    if (number !== undefined) return { ...describeField(number as TSchema), schema, optional };
  }
  switch (schema.type) {
    case "string":
      return { ...base, kind: "string" };
    case "number":
    case "integer":
      return { ...base, kind: "number", integer: schema.type === "integer" };
    case "boolean":
      return { ...base, kind: "boolean" };
    case "array": {
      const items: unknown = schema.items;
      // TypeBox array schemas always carry their element schema as `items`.
      return { ...base, kind: "array", items: describeField((items ?? {}) as TSchema) };
    }
    default:
      return { ...base, kind: "other" };
  }
}

/**
 * The fields of a form's object schema, by name. Throws when the schema is not a `t.Object`, because a form is a
 * set of named fields.
 *
 * @example
 * ```ts
 * describeForm(t.Object({ email: t.String() })).get("email")?.kind; // "string"
 * ```
 */
export function describeForm(schema: TSchema): ReadonlyMap<string, Field> {
  const properties: unknown = schema.properties;
  if (schema.type !== "object" || typeof properties !== "object" || properties === null) {
    throw new TypeError("defineForm(schema): the schema must be a t.Object({ ... }) with one property per field.");
  }
  const fields = new Map<string, Field>();
  // A t.Object's `properties` maps names to schemas.
  for (const [name, property] of Object.entries(properties as Record<string, TSchema>)) {
    fields.set(name, describeField(property));
  }
  return fields;
}

/** Strings a checkbox or select may send for `false`. */
const FALSE = new Set(["", "false", "off", "0", "no"]);

/**
 * Turns what a form sent for one field into what its schema expects. Strings become numbers and booleans;
 * values that are already typed (a live action's bound state, a JSON body) are kept. An empty string of an
 * optional field becomes `undefined`, so `t.Optional(t.String({ format: "email" }))` accepts an empty box. A
 * value that cannot be converted is returned as it was, and the schema then refuses it with a message.
 *
 * @example
 * ```ts
 * coerce(describeField(t.Integer()), ["42"]); // 42
 * coerce(describeField(t.Boolean()), []); // false: an unticked checkbox sends nothing
 * ```
 */
export function coerce(field: Field, sent: readonly unknown[]): unknown {
  if (field.kind === "array") {
    const items = field.items;
    return sent.map((item) => (items === null ? item : coerce(items, [item]))).filter((item) => item !== undefined);
  }
  // A field sent twice (two inputs of one name) takes the last value, as `URLSearchParams.get` would not.
  const value = sent.at(-1);
  // `t.Literal(true)` is a checkbox that must be ticked: read like any checkbox, then the literal decides.
  const checkbox = field.kind === "choice" && field.choices.every((choice) => typeof choice === "boolean");
  if (field.kind === "boolean" || checkbox) {
    if (value === undefined) return false;
    return typeof value === "string" ? !FALSE.has(value.toLowerCase()) : value;
  }
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    // An empty file input sends a nameless, empty file: the visitor chose nothing.
    return value instanceof Blob && value.size === 0 && (!(value instanceof File) || value.name === "")
      ? undefined
      : value;
  }
  if (value === "" && (field.optional || field.kind === "number" || field.kind === "upload")) return undefined;
  if (field.kind === "number") {
    const number = Number(value.trim());
    return value.trim() !== "" && Number.isFinite(number) ? number : value;
  }
  if (field.kind === "choice") {
    const match = field.choices.find((choice) => String(choice) === value);
    return match ?? value;
  }
  return value;
}
