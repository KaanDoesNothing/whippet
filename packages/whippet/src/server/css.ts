/**
 * Checks for dynamic values in the `style` attribute (decision 0021).
 *
 * HTML escaping already stops a value from leaving the attribute. These checks stop it from leaving its CSS
 * declaration or running code: no `;` or braces to start another declaration or rule, no comments or
 * backslash escapes to hide words, no unbalanced quotes or parentheses, no legacy script hooks
 * (`expression()`, `-moz-binding`, `behavior`), and every `url()` must hold a safe URL.
 */
import { isSafeUrl } from "./url";

// eslint-disable-next-line no-control-regex -- control characters have no business in a style value.
const FORBIDDEN_CHARS = /[{}<>\\\u0000-\u0008\u000a-\u001f\u007f]|\/\*|\*\//;
// `behavior` only as a property name, so `scroll-behavior` stays allowed.
const FORBIDDEN_WORDS = /expression\(|-moz-binding|(?:^|;)behavior:|javascript:|vbscript:|@import/;
const URL_FUNCTION = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
const QUOTED = /"[^"]*"|'[^']*'/g;

function balanced(text: string): boolean {
  const unquoted = text.replace(QUOTED, "");
  if (/["']/.test(unquoted)) return false;
  let depth = 0;
  for (const char of unquoted) {
    if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

function safeUrls(text: string): boolean {
  for (const match of text.matchAll(URL_FUNCTION)) {
    if (!isSafeUrl((match[1] ?? match[2] ?? match[3] ?? "").trim())) return false;
  }
  return true;
}

/**
 * Whether a value is safe as a list of declarations, as in `style={value}`. Semicolons are allowed.
 *
 * @example
 * ```ts
 * isSafeStyle("color: red; height: 2px"); // true
 * isSafeStyle("background: url(javascript:alert(1))"); // false
 * ```
 */
export function isSafeStyle(value: string): boolean {
  if (FORBIDDEN_CHARS.test(value)) return false;
  // Whitespace inside a word such as `expression (` is still read by old engines, so compare without it.
  if (FORBIDDEN_WORDS.test(value.toLowerCase().replace(/\s+/g, ""))) return false;
  return balanced(value) && safeUrls(value);
}

/**
 * Whether a value is safe as the value of one property, as in `style:height={value}`. Unlike
 * {@link isSafeStyle}, a `;` is rejected because it would start another declaration.
 *
 * @example
 * ```ts
 * isSafeStyleValue("calc(100% - 2px)"); // true
 * isSafeStyleValue("red; position: fixed"); // false
 * ```
 */
export function isSafeStyleValue(value: string): boolean {
  return !value.includes(";") && isSafeStyle(value);
}
