/**
 * Serializes a value as JSON that is safe inside a `<script>` element. The result still contains `"`, so in an
 * HTML attribute it must also go through the attribute escaping (`attr()` or `escape()`), like any other value.
 *
 * `<`, `>` and `&` are written as `\u003c`, `\u003e` and `\u0026`, so the text can never close the script
 * element or start a comment or character reference. U+2028 and U+2029 are escaped because older JavaScript
 * engines treat them as line breaks inside strings. `undefined` and functions, which have no JSON form,
 * become `null`.
 *
 * @example
 * ```ts
 * json({ name: "</script><script>alert(1)</script>" });
 * // '{"name":"\\u003c/script\\u003e\\u003cscript\\u003ealert(1)\\u003c/script\\u003e"}'
 * ```
 */
export function json(value: unknown): string {
  // JSON.stringify returns undefined for undefined, functions and symbols, despite its declared type.
  const text = JSON.stringify(value) as string | undefined;
  if (text === undefined) return "null";
  return text.replace(/[<>&\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
