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
  // Most values contain nothing to escape; testing first avoids allocating a new string for them.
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
