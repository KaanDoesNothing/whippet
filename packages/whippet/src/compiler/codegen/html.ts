/**
 * HTML facts the compiler needs at build time.
 */

/** Elements that never have content or a closing tag. */
export const VOID_ELEMENTS: ReadonlySet<string> = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);

/** Elements whose content is code, so dynamic content in them is a compile error (WHIP4001). */
export const RAW_TEXT_ELEMENTS: ReadonlySet<string> = new Set(["script", "style"]);

/** Valid `style:prop` names, including custom properties such as `--accent`. */
export const STYLE_PROPERTY = /^-{0,2}[a-zA-Z_][a-zA-Z0-9_-]*$/;

/**
 * Whether an attribute holds code or markup (`on*` handlers, `srcdoc`), so it may not have a dynamic value.
 *
 * @example
 * ```ts
 * isExecutableAttribute("onClick"); // true
 * ```
 */
export function isExecutableAttribute(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith("on") || lower === "srcdoc";
}

/**
 * Escapes literal attribute text from the template for a double-quoted attribute. Only `"` needs it:
 * everything else the author wrote, including character references, passes through (decision 0022).
 *
 * @example
 * ```ts
 * attributeLiteral('say "hi"'); // "say &quot;hi&quot;"
 * ```
 */
export function attributeLiteral(text: string): string {
  return text.replaceAll('"', "&quot;");
}

/**
 * The element name to write: a missing tag name means `div`.
 *
 * @example
 * ```ts
 * tagName(""); // "div"
 * ```
 */
export function tagName(name: string): string {
  return name === "" ? "div" : name;
}
