/**
 * Tags chosen when the server renders, for `{expr}(attrs)` elements (decision 0673): `Button(as="a")` and the like.
 */

const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9._-]*)?$/;

/**
 * Elements a dynamic tag may never be: their content is code or raw text, which the template's escaping does not
 * cover, or they change how the page itself loads.
 */
const REFUSED: ReadonlySet<string> = new Set([
  "script",
  "style",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "base",
  "meta",
  "link",
  "noscript",
  "template",
  "textarea",
  "title",
  "xmp",
  "plaintext",
  "noembed",
  "noframes",
  "html",
  "head",
  "body",
]);

const VOID: ReadonlySet<string> = new Set(["area", "br", "col", "hr", "img", "input", "source", "track", "wbr"]);

/**
 * Checks a tag chosen at render time and returns it in lower case. Throws a `TypeError` for anything that is not an
 * element name, or for an element whose content would not be escaped as text.
 *
 * @example
 * ```ts
 * tag("a"); // "a"
 * tag("my-card"); // "my-card"
 * tag("script"); // TypeError
 * ```
 */
export function tag(value: unknown): string {
  const name = typeof value === "string" ? value.toLowerCase() : "";
  if (!NAME.test(name) || REFUSED.has(name)) {
    throw new TypeError(
      `${JSON.stringify(value)} cannot be the tag of {expr}(...): use an element name such as "a" or "button" ` +
        "(not script, style, iframe or another element whose content is not text).",
    );
  }
  return name;
}

/**
 * Whether a tag from {@link tag} is a void element, written without content or a closing tag.
 *
 * @example
 * ```ts
 * isVoid("img"); // true
 * ```
 */
export function isVoid(name: string): boolean {
  return VOID.has(name);
}
