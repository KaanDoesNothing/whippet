/**
 * Field messages (decision 0451): what the visitor reads next to a field the schema refused. The kind of problem
 * comes from the field's schema and value, never from TypeBox's message, which is written for developers and can
 * quote the value. Every message can be replaced per field and per kind, by a string or a function (for i18n).
 */
import { formatSize } from "../server/size";
import type { Field } from "./schema";
import type { Limits } from "./upload";

/**
 * What was wrong with a field.
 *
 * @example
 * ```ts
 * const kind: IssueKind = "maxLength";
 * ```
 */
export type IssueKind =
  | "required"
  | "minLength"
  | "maxLength"
  | "format"
  | "pattern"
  | "number"
  | "integer"
  | "minimum"
  | "maximum"
  | "choice"
  | "minItems"
  | "maxItems"
  | "fileSize"
  | "fileType"
  | "invalid";

/**
 * One problem of one field, as message functions receive it.
 *
 * @example
 * ```ts
 * const issue: FieldIssue = { field: "name", kind: "maxLength", limit: 100 };
 * ```
 */
export interface FieldIssue {
  readonly field: string;
  readonly kind: IssueKind;
  /** The number in the rule: the length, the bound, the count or the byte size. */
  readonly limit?: number;
  /** The format name (`"email"`) for `format`; the allowed file extensions for `fileType`. */
  readonly detail?: string;
}

/**
 * A message: a string, or a function of the issue (call `t()` of `whippet-lang/i18n` in it for translated text).
 *
 * @example
 * ```ts
 * const message: Message = (issue) => t("form.tooLong", { max: issue.limit ?? 0 });
 * ```
 */
export type Message = string | ((issue: FieldIssue) => string);

/**
 * Messages for a form: per field, either one message for every problem or one per kind; `"*"` sets kinds for
 * every field.
 *
 * @example
 * ```ts
 * const messages: FormMessages = { email: "Enter an email address like ada@example.com.", "*": { required: "Required." } };
 * ```
 */
export type FormMessages = Readonly<Record<string, Message | Partial<Readonly<Record<IssueKind, Message>>>>>;

const FORMATS: Readonly<Record<string, string>> = {
  email: "Enter an email address like ada@example.com.",
  uri: "Enter a web address that starts with https://.",
  url: "Enter a web address that starts with https://.",
  date: "Enter a date.",
  "date-time": "Enter a date and time.",
  time: "Enter a time.",
};

const characters = (count: number) => `${count.toString()} character${count === 1 ? "" : "s"}`;

/**
 * The built-in English message for an issue.
 *
 * @example
 * ```ts
 * defaultMessage({ field: "name", kind: "maxLength", limit: 100 }); // "Use at most 100 characters."
 * ```
 */
export function defaultMessage(issue: FieldIssue): string {
  const limit = issue.limit ?? 0;
  switch (issue.kind) {
    case "required":
      return "This field is required.";
    case "minLength":
      return `Use at least ${characters(limit)}.`;
    case "maxLength":
      return `Use at most ${characters(limit)}.`;
    case "format":
      return FORMATS[issue.detail ?? ""] ?? "Enter a value in the expected format.";
    case "pattern":
      return "Enter a value in the expected format.";
    case "number":
      return "Enter a number.";
    case "integer":
      return "Enter a whole number.";
    case "minimum":
      return `Enter a number of at least ${limit.toString()}.`;
    case "maximum":
      return `Enter a number of at most ${limit.toString()}.`;
    case "choice":
      return "Choose one of the options.";
    case "minItems":
      return `Choose at least ${limit.toString()}.`;
    case "maxItems":
      return `Choose at most ${limit.toString()}.`;
    case "fileSize":
      return `Choose a file smaller than ${formatSize(limit)}.`;
    case "fileType":
      return `Choose a file of type ${issue.detail ?? "allowed here"}.`;
    case "invalid":
      return "Check this value.";
  }
}

const num = (value: unknown): number | undefined => (typeof value === "number" ? value : undefined);

/**
 * Why `value` does not satisfy `field`, as the first rule it breaks. Called only for a value the schema refused.
 *
 * @example
 * ```ts
 * issueOf("name", describeField(t.String({ maxLength: 3 })), "Ada Lovelace"); // { kind: "maxLength", limit: 3, ... }
 * ```
 */
export function issueOf(name: string, field: Field, value: unknown): FieldIssue {
  const issue = (kind: IssueKind, limit?: number, detail?: string): FieldIssue => ({
    field: name,
    kind,
    ...(limit === undefined ? {} : { limit }),
    ...(detail === undefined ? {} : { detail }),
  });
  const { schema } = field;
  if (value === undefined || value === null) return issue("required");
  switch (field.kind) {
    case "string": {
      if (typeof value !== "string") return issue("invalid");
      // UTF-16 units, as TypeBox counts `minLength` and `maxLength`.
      const length = value.length;
      const min = num(schema.minLength);
      const max = num(schema.maxLength);
      if (min !== undefined && length < min) return length === 0 ? issue("required") : issue("minLength", min);
      if (max !== undefined && length > max) return issue("maxLength", max);
      if (typeof schema.format === "string") return issue("format", undefined, schema.format);
      return issue("pattern");
    }
    case "number": {
      if (typeof value !== "number") return issue(field.integer ? "integer" : "number");
      if (field.integer && !Number.isInteger(value)) return issue("integer");
      const min = num(schema.minimum);
      const max = num(schema.maximum);
      const above = num(schema.exclusiveMinimum);
      const below = num(schema.exclusiveMaximum);
      if ((min !== undefined && value < min) || (above !== undefined && value <= above)) {
        return issue("minimum", min ?? above);
      }
      if ((max !== undefined && value > max) || (below !== undefined && value >= below)) {
        return issue("maximum", max ?? below);
      }
      return issue("invalid");
    }
    case "choice":
      // An unticked "I accept" box (`t.Literal(true)`) is a missing answer rather than a wrong one.
      return value === false ? issue("required") : issue("choice");
    case "array": {
      if (!Array.isArray(value)) return issue("invalid");
      const min = num(schema.minItems);
      const max = num(schema.maxItems);
      if (min !== undefined && value.length < min)
        return value.length === 0 ? issue("required") : issue("minItems", min);
      if (max !== undefined && value.length > max) return issue("maxItems", max);
      return issue("choice");
    }
    default:
      return issue("invalid");
  }
}

/**
 * The issue of a file that failed its limits, with the size or the allowed extensions filled in.
 *
 * @example
 * ```ts
 * fileIssue("avatar", "fileSize", limits); // { field: "avatar", kind: "fileSize", limit: 2097152 }
 * ```
 */
export function fileIssue(name: string, kind: "fileSize" | "fileType", limits: Limits): FieldIssue {
  if (kind === "fileSize") return { field: name, kind, limit: limits.maxSize };
  const names = [...new Set(limits.types.map((type) => (type.split("/")[1] ?? type).toUpperCase()))];
  return { field: name, kind, detail: names.join(", ") };
}

/**
 * The message for an issue: the form's own for that field and kind, then for every field (`"*"`), then the
 * built-in English one.
 *
 * @example
 * ```ts
 * messageFor({ email: "Enter your email." }, { field: "email", kind: "format", detail: "email" }); // "Enter your email."
 * ```
 */
export function messageFor(messages: FormMessages, issue: FieldIssue): string {
  const pick = (entry: FormMessages[string] | undefined): Message | undefined =>
    entry === undefined || typeof entry === "string" || typeof entry === "function" ? entry : entry[issue.kind];
  const message = pick(messages[issue.field]) ?? pick(messages["*"]);
  if (message === undefined) return defaultMessage(issue);
  return typeof message === "string" ? message : message(issue);
}
