/**
 * HTML escaping for text content and quoted attribute values.
 *
 * Both contexts use the same five replacements, so one function serves both. Every value that reaches the
 * page passes through here unless the template says `@html`.
 */

/** Where a value keeps markup of its own for template text; only `whippet-lang/emoji` sets it (decision 0510). */
const OWN_HTML = Symbol.for("whippet.html");
const SPECIAL = /[&<>"']/;
const SPECIAL_ALL = /[&<>"']/g;
const REPLACEMENTS: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/**
 * Converts a value to the text the template shows: `null` and `undefined` show nothing, anything else is
 * `String(value)`.
 *
 * @example
 * ```ts
 * toText(null); // ""
 * toText(0); // "0"
 * ```
 */
export function toText(value: unknown): string {
  // Templates show values the way JavaScript's String() does, objects included, as most template engines do.
  // eslint-disable-next-line @typescript-eslint/no-base-to-string
  return value === null || value === undefined ? "" : String(value);
}

/** Bun's escaper on the server; `null` in the browser, where this module also runs (decision 0501). */
const native = typeof Bun === "undefined" ? null : Bun.escapeHTML;

/**
 * Escapes a value for HTML text or a double- or single-quoted attribute value.
 *
 * @example
 * ```ts
 * escape('<a href="x">'); // "&lt;a href=&quot;x&quot;&gt;"
 * escape(undefined); // ""
 * ```
 */
export function escape(value: unknown): string {
  // A number's text is digits, signs, `.`, `e`, `NaN` or `Infinity`: nothing to escape (decision 0810).
  if (typeof value === "number") return String(value);
  // A value may carry its own markup for text (an emoji's accessible span, decision 0510). Only template text calls
  // `escape` with the value itself; attributes convert to text first, so there the value is its plain string.
  if (typeof value === "object" && value !== null) {
    const own: unknown = Reflect.get(value, OWN_HTML);
    if (typeof own === "string") return own;
  }
  const text = toText(value);
  // In the browser, client-rendered blocks escape with the same rules (decision 0501), without Bun's escaper.
  if (native === null) return escapeReference(text);
  // Bun's native escaper replaces the same five characters, 3 to 13 times faster than a regex replace
  // (decision 0251). It writes `'` as `&#x27;`; output stays `&#39;` as before. Every `&` in its output starts
  // an entity it wrote, so `&#x27;` there can only come from a `'`.
  const escaped = native(text);
  return escaped.length !== text.length && text.includes("'") ? escaped.replaceAll("&#x27;", "&#39;") : escaped;
}

/**
 * The reference implementation of {@link escape}: one regex replace. Kept for the equivalence test and the
 * escaping benchmark.
 *
 * @example
 * ```ts
 * escapeReference("it's <b>"); // "it&#39;s &lt;b&gt;"
 * ```
 */
export function escapeReference(value: unknown): string {
  const text = toText(value);
  return SPECIAL.test(text) ? text.replace(SPECIAL_ALL, (char) => REPLACEMENTS[char] ?? char) : text;
}

/**
 * Output for `@html expr`: the value unescaped, with `null` and `undefined` showing nothing.
 *
 * @example
 * ```ts
 * raw("<b>bold</b>"); // "<b>bold</b>"
 * ```
 */
export function raw(value: unknown): string {
  return toText(value);
}
