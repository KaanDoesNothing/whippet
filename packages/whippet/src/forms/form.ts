/**
 * `defineForm(schema)` (decision 0450): one `t` schema checks a form the same way whether it arrives as a plain
 * post without JavaScript or as bound state in a live action, and answers with the data, or with a message per
 * field and the values to show again.
 */
import { getSchemaValidator, type Static, type TSchema } from "elysia";
import type { ResolvedContext } from "../session/types";
import { readForm } from "./body";
import { formSettings } from "./config";
import { retryResponse, submittedFor, type Submitted } from "./flash";
import { readToken, REFUSED } from "./live-upload";
import { fileIssue, issueOf, messageFor, type FieldIssue, type FormMessages } from "./messages";
import { coerce, describeForm, type Field } from "./schema";
import { isReceived, limitsOf, receiveFile, type ReceivedFile, type UploadSchema } from "./upload";

/**
 * A `t.Object` schema, described structurally: Elysia does not re-export TypeBox's `TObject`.
 *
 * @example
 * ```ts
 * const schema: TObject = t.Object({ email: t.String() });
 * ```
 */
export type TObject = TSchema & { readonly properties: Readonly<Record<string, TSchema>> };

/** The names of a schema's `upload()` fields. */
type UploadKeys<S extends TObject> = {
  [K in keyof S["properties"]]: S["properties"][K] extends UploadSchema ? K : never;
}[keyof S["properties"]];

/**
 * What a valid form gives your code: the schema's type, with a {@link ReceivedFile} for each `upload()` field.
 *
 * @example
 * ```ts
 * type Contact = FormValues<typeof contact.schema>; // { name: string; email: string; ... }
 * ```
 */
export type FormValues<S extends TObject> = Omit<Static<S>, UploadKeys<S>> & {
  // An optional key of the static type is a `t.Optional(upload())`.
  [K in UploadKeys<S> & keyof Static<S>]: object extends Pick<Static<S>, K> ? ReceivedFile | undefined : ReceivedFile;
};

/**
 * The answer of `form.parse`: the data, or a message per field. Both carry the values as sent, for the page to
 * show again (never passwords or files).
 *
 * @example
 * ```ts
 * const result: FormResult<typeof schema> = await contact.parse(request);
 * if (!result.ok) return contact.retry(result, "/contact");
 * ```
 */
export type FormResult<S extends TObject> =
  | { readonly ok: true; readonly data: FormValues<S>; readonly values: Submitted["values"] }
  | { readonly ok: false; readonly errors: Readonly<Record<string, string>>; readonly values: Submitted["values"] };

/**
 * Options of {@link defineForm}.
 *
 * @example
 * ```ts
 * const options: FormOptions = { name: "signup", sensitive: ["password"], messages: { email: "Enter your email." } };
 * ```
 */
export interface FormOptions {
  /** Tells two forms of one page apart after a refused post. Default `"form"`. */
  readonly name?: string;
  /** Messages per field and kind of problem, as strings or functions (decision 0451). */
  readonly messages?: FormMessages;
  /**
   * Fields never sent back to the page after a refused post. Fields named like a password, secret or token and
   * every upload are always left out.
   */
  readonly sensitive?: readonly string[];
}

/**
 * What can be parsed: a request, the platform's form data, or values already read (Elysia's `body`, live state).
 *
 * @example
 * ```ts
 * const input: FormInput = new URLSearchParams({ email: "ada@example.com" });
 * ```
 */
export type FormInput = Request | globalThis.FormData | URLSearchParams | Readonly<Record<string, unknown>>;

/**
 * A form, made by {@link defineForm}.
 *
 * @example
 * ```ts
 * const result = await contact.parse(request);
 * ```
 */
export interface Form<S extends TObject> {
  readonly schema: S;
  readonly name: string;
  /**
   * Checks a submission. A `Request` is read with the app's `uploads.maxRequestSize`. Pass `ctx` when the form has
   * upload fields and the values come from a live action, so upload tokens are checked against the visitor.
   * Anything else than a {@link FormInput} (an absent body, a JSON array) counts as an empty form.
   */
  parse(input: unknown, ctx?: ResolvedContext): Promise<FormResult<S>>;
  /**
   * The `303 See Other` back to the form's page after a refused post, keeping the values and messages for
   * {@link Form.submitted}. `errors` adds or replaces messages, for checks only your code can make.
   */
  retry(
    result: { readonly values: Submitted["values"]; readonly errors?: Readonly<Record<string, string>> },
    to: string,
    errors?: Readonly<Record<string, string>>,
  ): Promise<Response>;
  /** In a page's `@route`: the values and messages of the last refused post of this form, or empty ones. */
  submitted(): Promise<Submitted>;
}

/** Fields whose values never go back to the page, whatever the options say. */
const ALWAYS_SENSITIVE = /pass(word|code|phrase)|secret|token|card|cvc|cvv|pin$/i;

/**
 * The key of a message about the whole form, such as a body over the size limit.
 *
 * @example
 * ```ts
 * if (!result.ok && result.errors[FORM_ERROR]) console.warn(result.errors[FORM_ERROR]);
 * ```
 */
export const FORM_ERROR = "form";

/** Every value sent per field name, from any input. */
function entries(input: globalThis.FormData | URLSearchParams | Readonly<Record<string, unknown>>) {
  const sent = new Map<string, unknown[]>();
  if (input instanceof globalThis.FormData || input instanceof URLSearchParams) {
    // Both iterate as [name, value] pairs; FormData values may be files.
    for (const [name, value] of input as Iterable<[string, unknown]>)
      sent.set(name, [...(sent.get(name) ?? []), value]);
  } else {
    for (const [name, value] of Object.entries(input)) sent.set(name, Array.isArray(value) ? value : [value]);
  }
  return sent;
}

const shown = (value: unknown): string | null =>
  typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : null;

/** What the page may show again: strings only, never sensitive fields or files. */
function keptValues(
  fields: ReadonlyMap<string, Field>,
  sent: ReadonlyMap<string, readonly unknown[]>,
  sensitive: ReadonlySet<string>,
): Record<string, string | string[]> {
  const values: Record<string, string | string[]> = {};
  for (const [name, field] of fields) {
    if (field.kind === "upload" || sensitive.has(name) || ALWAYS_SENSITIVE.test(name)) continue;
    const strings = (sent.get(name) ?? []).flatMap((value) => {
      const text = shown(value);
      return text === null ? [] : [text];
    });
    if (strings.length === 0) continue;
    values[name] = field.kind === "array" ? strings : (strings.at(-1) ?? "");
  }
  return values;
}

/**
 * Defines a form from a `t.Object` schema: one property per field, with the limits the visitor must keep. Use the
 * same form in the route that receives a plain post and in the live action that handles the JavaScript version,
 * and both refuse the same values with the same messages.
 *
 * @example
 * ```ts
 * // app/forms.ts
 * import { t } from "elysia";
 * import { defineForm } from "whippet-lang/forms";
 *
 * export const contact = defineForm(
 *   t.Object({
 *     name: t.String({ minLength: 1, maxLength: 100 }),
 *     email: t.String({ format: "email", maxLength: 254 }),
 *     message: t.String({ minLength: 10, maxLength: 5000 }),
 *   }),
 *   { name: "contact", messages: { message: { minLength: "Tell us a little more (10 characters or more)." } } },
 * );
 *
 * // app/api/contact.ts
 * export async function POST({ request }: ApiContext) {
 *   const result = await contact.parse(request);
 *   if (!result.ok) return contact.retry(result, "/contact");
 *   await sendMessage(result.data);
 *   return Response.redirect("/contact/thanks", 303);
 * }
 * ```
 */
export function defineForm<S extends TObject>(schema: S, options: FormOptions = {}): Form<S> {
  const fields = describeForm(schema);
  const name = options.name ?? "form";
  if (!/^[\w-]{1,64}$/.test(name)) {
    throw new TypeError(`defineForm(schema, { name }): ${JSON.stringify(name)} must be letters, digits, "-" or "_".`);
  }
  const messages = options.messages ?? {};
  const sensitive = new Set(options.sensitive ?? []);
  // One validator per field, built once. Unknown keywords (the upload marker) are ignored by TypeBox.
  const validators = new Map([...fields].map(([field, { schema: own }]) => [field, getSchemaValidator(own)]));

  const checkUpload = async (
    field: string,
    value: unknown,
    options: NonNullable<Field["upload"]>,
    ctx: ResolvedContext | undefined,
  ): Promise<ReceivedFile | FieldIssue> => {
    const limits = limitsOf(options);
    if (value === REFUSED.fileSize || value === REFUSED.fileType) {
      return fileIssue(field, value === REFUSED.fileSize ? "fileSize" : "fileType", limits);
    }
    if (typeof value === "string") {
      if (ctx === undefined) {
        throw new TypeError(
          `${name}.parse(values, ctx): ${field} holds an upload token, which is checked against the visitor; ` +
            `pass ctx as the second argument.`,
        );
      }
      const token = await readToken(value, ctx);
      const storage = formSettings().storage;
      const blob = token === null ? null : await storage.read(token.key);
      // A forged, expired or another visitor's token, or a file already saved: the visitor must choose it again.
      if (token === null || blob === null) return { field, kind: "required" };
      const checked = await receiveFile(
        {
          blob,
          name: token.name,
          moveTo: async (target, key) => {
            if (target !== storage) return false;
            await storage.move(token.key, key);
            // Saved: it no longer counts against the visitor's pending uploads (decision 0482).
            await formSettings().pending.release(token.key);
            return true;
          },
        },
        limits,
      );
      return isReceived(checked) ? checked : fileIssue(field, checked.kind, limits);
    }
    if (!(value instanceof Blob)) return { field, kind: "invalid" };
    const named = value instanceof File ? value.name : "";
    const checked = await receiveFile({ blob: value, name: named, moveTo: null }, limits);
    return isReceived(checked) ? checked : fileIssue(field, checked.kind, limits);
  };

  const parse = async (input: unknown, ctx?: ResolvedContext): Promise<FormResult<S>> => {
    let source: globalThis.FormData | URLSearchParams | Readonly<Record<string, unknown>>;
    if (input instanceof Request) {
      const read = await readForm(input, formSettings().maxRequestSize);
      if (read === null) {
        return { ok: false, errors: { [FORM_ERROR]: "This form is larger than the server accepts." }, values: {} };
      }
      source = read;
    } else if (input instanceof globalThis.FormData || input instanceof URLSearchParams) {
      source = input;
    } else if (typeof input === "object" && input !== null && !Array.isArray(input)) {
      // A plain object: Elysia's parsed body or live state; its values are read as sent.
      source = input as Readonly<Record<string, unknown>>;
    } else source = {};
    const sent = entries(source);
    const values = keptValues(fields, sent, sensitive);
    const data: Record<string, unknown> = {};
    const errors: Record<string, string> = {};
    for (const [field, description] of fields) {
      const value = coerce(description, sent.get(field) ?? []);
      if (value === undefined && description.optional) continue;
      if (description.upload !== null) {
        const checked =
          value === undefined
            ? { field, kind: "required" as const }
            : await checkUpload(field, value, description.upload, ctx);
        if ("kind" in checked) errors[field] = messageFor(messages, checked);
        else data[field] = checked;
        continue;
      }
      const validator = validators.get(field);
      const result = validator?.safeParse(value);
      if (result?.success === true) data[field] = result.data;
      else errors[field] = messageFor(messages, issueOf(field, description, value));
    }
    if (Object.keys(errors).length > 0) return { ok: false, errors, values };
    // Every field passed its own schema, so `data` holds the schema's type, files as ReceivedFile.
    return { ok: true, data: data as FormValues<S>, values };
  };

  const form: Form<S> = {
    schema,
    name,
    parse,
    retry: (result, to, extra = {}) =>
      retryResponse(name, to, { values: result.values, errors: { ...(result.errors ?? {}), ...extra } }),
    submitted: () => submittedFor(name),
  };
  return Object.freeze(form);
}
