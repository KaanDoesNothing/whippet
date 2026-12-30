/**
 * ICU-lite messages (decision 0292): `{name}` interpolation, `{count, plural, =0 {...} one {...} other {...}}` with
 * `#` for the number, and `{kind, select, a {...} other {...}}`. Quoting follows ICU: `''` is one apostrophe and
 * `'{...}'` is literal text. The result is plain text: templates escape it like any other value.
 */

/** A parsed message: text and the arguments between it. */
export type MessagePart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "arg"; readonly name: string }
  | { readonly kind: "number" }
  | {
      readonly kind: "plural" | "select";
      readonly name: string;
      readonly options: ReadonlyMap<string, readonly MessagePart[]>;
    };

/**
 * The values a message interpolates.
 *
 * @example
 * ```ts
 * const params: MessageParams = { name: "Ada", count: 3 };
 * ```
 */
export type MessageParams = Readonly<Record<string, string | number>>;

/**
 * A message that does not parse. Catalogs are parsed when they load, so a broken message stops the request that
 * first needs the catalog, with the locale and key in the message.
 *
 * @example
 * ```ts
 * parseMessage("{count, plural, one {#}"); // throws MessageSyntaxError
 * ```
 */
export class MessageSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MessageSyntaxError";
  }
}

const PLURAL_SELECTOR = /^(?:=\d+|zero|one|two|few|many|other)$/;
const NAME = /^[A-Za-z_$][\w$]*$/;

class Parser {
  at = 0;
  constructor(readonly source: string) {}

  fail(problem: string): never {
    throw new MessageSyntaxError(`${problem} at character ${String(this.at + 1)} of ${JSON.stringify(this.source)}.`);
  }

  /** Parts until the end of the source or an unmatched `}`; `#` is the number inside a plural option. */
  parts(inPlural: boolean): MessagePart[] {
    const parts: MessagePart[] = [];
    let text = "";
    const flush = (): void => {
      if (text !== "") parts.push({ kind: "text", text });
      text = "";
    };
    while (this.at < this.source.length) {
      const char = this.source[this.at] ?? "";
      if (char === "}") break;
      if (char === "'") {
        text += this.quoted(inPlural);
        continue;
      }
      if (char === "{") {
        flush();
        parts.push(this.argument());
        continue;
      }
      if (char === "#" && inPlural) {
        flush();
        parts.push({ kind: "number" });
        this.at += 1;
        continue;
      }
      text += char;
      this.at += 1;
    }
    flush();
    return parts;
  }

  /** An apostrophe: `''` is one apostrophe, `'{`, `'}` or `'#` (in a plural) starts literal text up to the next `'`. */
  quoted(inPlural: boolean): string {
    const next = this.source[this.at + 1];
    if (next === "'") {
      this.at += 2;
      return "'";
    }
    if (next !== "{" && next !== "}" && !(next === "#" && inPlural)) {
      this.at += 1;
      return "'";
    }
    const end = this.source.indexOf("'", this.at + 1);
    const close = end === -1 ? this.source.length : end;
    const literal = this.source.slice(this.at + 1, close);
    this.at = end === -1 ? close : close + 1;
    return literal;
  }

  argument(): MessagePart {
    this.at += 1;
    const header = this.until(/[,}]/).trim();
    if (!NAME.test(header)) this.fail(`"${header}" is not an argument name such as {name}`);
    if (this.source[this.at] === "}") {
      this.at += 1;
      return { kind: "arg", name: header };
    }
    this.at += 1;
    const type = this.until(/[,}]/).trim();
    if (type !== "plural" && type !== "select") this.fail(`"${type}" is not "plural" or "select"`);
    if (this.source[this.at] !== ",") this.fail(`{${header}, ${type}} needs options such as other {...}`);
    this.at += 1;
    const options = new Map<string, readonly MessagePart[]>();
    for (;;) {
      this.skipSpace();
      if (this.source[this.at] === "}") break;
      const selector = this.until(/[\s{}]/);
      if (selector === "") this.fail("expected an option such as other {...}");
      if (type === "plural" && !PLURAL_SELECTOR.test(selector)) {
        this.fail(`"${selector}" is not a plural option (=0, zero, one, two, few, many, other)`);
      }
      this.skipSpace();
      if (this.source[this.at] !== "{") this.fail(`option "${selector}" needs a message in {...}`);
      this.at += 1;
      options.set(selector, this.parts(type === "plural"));
      if (this.source[this.at] !== "}") this.fail(`option "${selector}" is missing its closing }`);
      this.at += 1;
    }
    if (!options.has("other")) this.fail(`{${header}, ${type}} needs an "other" option`);
    this.at += 1;
    return { kind: type, name: header, options };
  }

  until(stop: RegExp): string {
    const start = this.at;
    while (this.at < this.source.length && !stop.test(this.source[this.at] ?? "")) this.at += 1;
    if (this.at >= this.source.length) this.fail("the message ends inside {...}");
    return this.source.slice(start, this.at);
  }

  skipSpace(): void {
    while (/\s/.test(this.source[this.at] ?? "")) this.at += 1;
  }
}

/**
 * Parses a message.
 *
 * @example
 * ```ts
 * parseMessage("Hello {name}"); // [{ kind: "text", text: "Hello " }, { kind: "arg", name: "name" }]
 * ```
 */
export function parseMessage(source: string): readonly MessagePart[] {
  const parser = new Parser(source);
  const parts = parser.parts(false);
  if (parser.at < source.length) parser.fail("unexpected }");
  return parts;
}

/** Number formatters and plural rules per locale, built once. */
const numbers = new Map<string, Intl.NumberFormat>();
const plurals = new Map<string, Intl.PluralRules>();

function numberFormat(locale: string): Intl.NumberFormat {
  let found = numbers.get(locale);
  if (found === undefined) {
    found = new Intl.NumberFormat(locale);
    numbers.set(locale, found);
  }
  return found;
}

function pluralRules(locale: string): Intl.PluralRules {
  let found = plurals.get(locale);
  if (found === undefined) {
    found = new Intl.PluralRules(locale);
    plurals.set(locale, found);
  }
  return found;
}

function show(value: string | number, locale: string): string {
  return typeof value === "number" ? numberFormat(locale).format(value) : value;
}

/**
 * Formats parsed parts with `params` in `locale`. A missing argument is written as `{name}`, so a forgotten
 * parameter is visible on the page rather than an empty string.
 *
 * @example
 * ```ts
 * formatParts(parseMessage("{n, plural, one {# item} other {# items}}"), { n: 3 }, "en"); // "3 items"
 * ```
 */
export function formatParts(
  parts: readonly MessagePart[],
  params: MessageParams,
  locale: string,
  count: number | null = null,
): string {
  let out = "";
  for (const part of parts) {
    if (part.kind === "text") out += part.text;
    else if (part.kind === "number") out += count === null ? "#" : numberFormat(locale).format(count);
    else {
      const value = Object.hasOwn(params, part.name) ? params[part.name] : undefined;
      if (value === undefined) out += `{${part.name}}`;
      else if (part.kind === "arg") out += show(value, locale);
      else if (part.kind === "select") {
        const chosen = part.options.get(String(value)) ?? part.options.get("other") ?? [];
        out += formatParts(chosen, params, locale, count);
      } else {
        const n = Number(value);
        const chosen =
          part.options.get(`=${String(n)}`) ??
          part.options.get(pluralRules(locale).select(n)) ??
          part.options.get("other");
        out += formatParts(chosen ?? [], params, locale, n);
      }
    }
  }
  return out;
}
