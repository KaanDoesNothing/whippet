/**
 * HTML escaping for text content and quoted attribute values.
 *
 * Both contexts use the same five replacements, so one function serves both. Every value that reaches the
 * page passes through here unless the template says `@html`.
 */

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
  const text = toText(value);
  // Bun's native escaper replaces the same five characters, 3 to 13 times faster than a regex replace
  // (decision 0251). It writes `'` as `&#x27;`; output stays `&#39;` as before. Every `&` in its output starts
  // an entity it wrote, so `&#x27;` there can only come from a `'`.
  const escaped = Bun.escapeHTML(text);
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
