/**
 * Attribute output for compiled templates.
 *
 * Rules from the brief: `null`, `undefined` and `false` omit an attribute and `true` writes it bare, except
 * `aria-*` and `data-*`, which write `"true"` and `"false"`. On top of that, each attribute is escaped for
 * its context: URL attributes must hold a safe URL, `style` must hold safe CSS, and names from spreads are
 * checked because they come from data, not from the template (decision 0021).
 */
import { isSafeStyle, isSafeStyleValue } from "./css";
import { decodeForCheck } from "./entities";
import { escape, toText } from "./escape";
import { joinRuntime, type JoinRuntime } from "./forward";
import { BLOCKED_URL, isSafeUrlValue, isUrlAttribute } from "./url";

/**
 * A quoted attribute value written in the template, such as `title="Hi {name}"`.
 *
 * `html` is what goes between the quotes: literal text as the author wrote it, values escaped. `value` is
 * what the browser reads after decoding, which is what the URL and style checks must judge. A `literal`
 * value has no interpolation; it is trusted like the rest of the template and never checked.
 *
 * @example
 * ```ts
 * new AttrText("a &amp; b", "a & b", true);
 * ```
 */
export class AttrText {
  constructor(
    readonly html: string,
    readonly value: string,
    readonly literal: boolean,
  ) {}
}

/**
 * A `{...expr}` spread among an element's attributes, see {@link attrs}. `depth` is the number of browser roots
 * around the element, which places handlers forwarded from a component call (decision 0671).
 */
export class Spread {
  constructor(
    readonly value: unknown,
    readonly depth = 0,
  ) {}
}

/**
 * Builds an interpolated attribute value. `statics` are the literal pieces as HTML (the compiler has already
 * escaped `"` in them); `values` go between them.
 *
 * @example
 * ```ts
 * text(["Hi ", "!"], ["<Ada>"]).html; // "Hi &lt;Ada&gt;!"
 * ```
 */
export function text(statics: readonly string[], values: readonly unknown[]): AttrText {
  let html = statics[0] ?? "";
  let value = decodeForCheck(html);
  for (let i = 0; i < values.length; i += 1) {
    const part = toText(values[i]);
    const literal = statics[i + 1] ?? "";
    html += escape(part) + literal;
    value += part + decodeForCheck(literal);
  }
  return new AttrText(html, value, false);
}

/**
 * Wraps literal attribute HTML from the template, used where literal and dynamic attributes are merged at
 * runtime (elements with a spread).
 *
 * @example
 * ```ts
 * attrs([["class", lit("card")], spread(rest)]);
 * ```
 */
export function lit(html: string): AttrText {
  return new AttrText(html, html, true);
}

/**
 * Marks a value to be spread into an element's attributes, at `depth` browser roots (decision 0671).
 *
 * @example
 * ```ts
 * attrs([spread({ title: "Hi" })]); // ' title="Hi"'
 * ```
 */
export function spread(value: unknown, depth = 0): Spread {
  return new Spread(value, depth);
}

// Stricter than HTML requires: a name may not contain whitespace, quotes, `<`, `>`, `/`, `=` or controls.
// eslint-disable-next-line no-control-regex -- control characters are exactly what must be rejected.
const VALID_NAME = /^[^\s"'<>/=`\u0000-\u001f\u007f-\u009f]+$/u;
const VALID_STYLE_PROPERTY = /^-{0,2}[a-zA-Z_][a-zA-Z0-9_-]*$/;

function isEnumerated(lower: string): boolean {
  return lower.startsWith("aria-") || lower.startsWith("data-");
}

/** Attributes whose value is code or markup: dynamic values are never allowed in them. */
function isExecutable(lower: string): boolean {
  return lower.startsWith("on") || lower === "srcdoc";
}

/** What the value rules need to know about an attribute name. */
interface NameRules {
  readonly lower: string;
  readonly enumerated: boolean;
  readonly executable: boolean;
  readonly url: boolean;
}

function rulesOf(name: string): NameRules {
  const lower = name.toLowerCase();
  return { lower, enumerated: isEnumerated(lower), executable: isExecutable(lower), url: isUrlAttribute(lower) };
}

/**
 * The rules of names {@link attr} was called with, which are the template's own names, so the name check and the
 * lookups run once per name rather than once per attribute written (decision 0810). Only names that passed the check
 * are kept, and no more than `KNOWN_LIMIT`, so a caller passing names from data cannot grow it without bound.
 */
const known = new Map<string, NameRules>();
const KNOWN_LIMIT = 1024;

function knownRules(name: string): NameRules {
  let rules = known.get(name);
  if (rules === undefined) {
    checkName(name);
    rules = rulesOf(name);
    if (known.size < KNOWN_LIMIT) known.set(name, rules);
  }
  return rules;
}

function blockedOrChecked(name: string, rules: NameRules, value: string, html: string): string {
  if (rules.url && !isSafeUrlValue(rules.lower, value)) return ` ${name}="${BLOCKED_URL}"`;
  if (rules.lower === "style" && !isSafeStyle(value)) return "";
  return ` ${name}="${html}"`;
}

function render(name: string, rules: NameRules, value: unknown): string {
  if (value instanceof AttrText) {
    return value.literal ? ` ${name}="${value.html}"` : blockedOrChecked(name, rules, value.value, value.html);
  }
  if (value === null || value === undefined) return "";
  if (value === false) return rules.enumerated ? ` ${name}="false"` : "";
  if (value === true) return rules.enumerated ? ` ${name}="true"` : ` ${name}`;
  const str = toText(value);
  return blockedOrChecked(name, rules, str, escape(str));
}

function checkName(name: string): void {
  if (!VALID_NAME.test(name)) throw new TypeError(`Invalid attribute name ${JSON.stringify(name)}.`);
}

function checkExecutable(name: string, rules: NameRules, value: unknown): void {
  if (!rules.executable) return;
  if (value === null || value === undefined || value === false) return;
  if (value instanceof AttrText && value.literal) return;
  throw new TypeError(
    `The attribute "${name}" cannot have a dynamic value: it would run as code. Use on: handlers instead.`,
  );
}

/**
 * Writes one attribute with a dynamic value, including its leading space, or `""` when omitted.
 *
 * @example
 * ```ts
 * attr("disabled", true); // " disabled"
 * attr("aria-expanded", false); // ' aria-expanded="false"'
 * attr("href", "javascript:alert(1)"); // ' href="about:invalid#whippet-unsafe-url"'
 * ```
 */
export function attr(name: string, value: unknown): string {
  const rules = knownRules(name);
  checkExecutable(name, rules, value);
  return render(name, rules, value);
}

function classPart(value: unknown): string {
  if (value === null || value === undefined || typeof value === "boolean") return "";
  if (value instanceof AttrText) return value.html.trim();
  return escape(toText(value).trim());
}

/**
 * Writes the `class` attribute from literal classes and dynamic parts. Parts that are `null`, `undefined`
 * or booleans add nothing, so conditional classes compile to `cond ? "name" : null`. Repeated classes are
 * written once, where they first appear (decision 0007).
 *
 * @example
 * ```ts
 * classAttr("card", [isActive ? "active" : null, "card"]); // ' class="card active"'
 * ```
 */
export function classAttr(staticHtml: string, parts: readonly unknown[]): string {
  // Every part is split at white space, so joining the parts with a line break keeps the same class names in the
  // same order: the joined text decides the answer, and the answer is remembered by it. `class={buttonVariants()}`
  // gives the same 300 characters on every render, and splitting them into a set was a tenth of a request in the
  // tracker's issue list (decision 0890).
  let text = staticHtml;
  for (const part of parts) text = text === "" ? classPart(part) : `${text}\n${classPart(part)}`;
  const known = classAttrs.get(text);
  if (known !== undefined) return known;
  const names = new Set<string>();
  addClassNames(names, text);
  const html = names.size === 0 ? "" : ` class="${[...names].join(" ")}"`;
  // Class values can come from data, so the map is bounded: when it is full, its oldest entry goes.
  if (classAttrs.size >= CLASS_ATTR_LIMIT) {
    const oldest = classAttrs.keys().next();
    if (oldest.done !== true) classAttrs.delete(oldest.value);
  }
  classAttrs.set(text, html);
  return html;
}

/** The `class` attributes written so far, by the joined text of their parts. */
const classAttrs = new Map<string, string>();
const CLASS_ATTR_LIMIT = 2048;

const SPACE = /\s/;

function addClassNames(names: Set<string>, part: string): void {
  if (part === "") return;
  // A single class name, the usual case, needs no split (decision 0251).
  if (!SPACE.test(part)) names.add(part);
  else for (const name of part.split(/\s+/)) if (name !== "") names.add(name);
}

function trimDeclarations(html: string): string {
  return html.trim().replace(/;\s*$/, "");
}

function declarations(value: unknown): string {
  if (value === null || value === undefined || typeof value === "boolean") return "";
  if (value instanceof AttrText) {
    return value.literal || isSafeStyle(value.value) ? trimDeclarations(value.html) : "";
  }
  const str = toText(value);
  return isSafeStyle(str) ? trimDeclarations(escape(str)) : "";
}

function property(name: string, value: unknown): string {
  if (value === null || value === undefined || value === false) return "";
  if (value instanceof AttrText) {
    return value.literal || isSafeStyleValue(value.value) ? `${name}: ${value.html}` : "";
  }
  const str = toText(value);
  return isSafeStyleValue(str) ? `${name}: ${escape(str)}` : "";
}

/**
 * Writes the `style` attribute from literal declarations and dynamic entries. An entry with a property name
 * comes from `style:prop={value}`; an entry with `null` is a dynamic declaration list from `style={value}`.
 * Unsafe or empty values are left out.
 *
 * @example
 * ```ts
 * styleAttr("color: red", [["height", "50%"]]); // ' style="color: red; height: 50%"'
 * ```
 */
export function styleAttr(staticHtml: string, entries: readonly (readonly [string | null, unknown])[]): string {
  let out = trimDeclarations(staticHtml);
  for (const [name, value] of entries) {
    const html = name === null ? declarations(value) : property(name, value);
    if (html !== "") out = out === "" ? html : `${out}; ${html}`;
  }
  return out === "" ? "" : ` style="${out}"`;
}

/** One attribute of an element with a spread: a name and value, or a spread object. */
export type AttrEntry = readonly [name: string, value: unknown] | Spread;

/**
 * Writes all attributes of an element that has a spread. Entries apply in order, so a later attribute
 * replaces an earlier one of the same name, while classes and styles are combined. Only own enumerable string
 * keys of a spread object are used, so inherited and `__proto__` keys cannot pollute anything.
 *
 * Names from a spread must be valid attribute names, and `on*` and `srcdoc` may not get values from one.
 * Both throw a `TypeError`, because silently dropping them would hide a bug.
 *
 * @example
 * ```ts
 * attrs([["class", lit("btn")], spread({ class: "big", type: "button" })]);
 * // ' class="btn big" type="button"'
 * ```
 */
export function attrs(entries: readonly AttrEntry[]): string {
  return spreadAttrs(entries, joinRuntime);
}

/**
 * {@link attrs} with the joining of runtime attributes passed in (decision 0671). Client blocks call it from
 * `whippet:template` with `joinRuntime` from a piece of its own, so pages whose blocks have no spread never
 * download that code (decision 0682). Without `join`, runtime attributes follow the usual rules.
 *
 * @example
 * ```ts
 * spreadAttrs([spread({ title: "Hi" })]); // ' title="Hi"'
 * ```
 */
export function spreadAttrs(entries: readonly AttrEntry[], join?: JoinRuntime): string {
  const classes: unknown[] = [];
  const styles: (readonly [string | null, unknown])[] = [];
  // Keyed by lower-case name, because HTML attribute names are case-insensitive. Updating a key keeps its
  // first position, so output order follows the template.
  const named = new Map<string, readonly [string, unknown]>();

  const add = (name: string, value: unknown, depth = 0): void => {
    const lower = name.toLowerCase();
    // The element's own handlers and those of its caller both run (decision 0671).
    const joined = join?.(lower, named.get(lower), value, depth);
    if (joined !== undefined) {
      named.set(lower, [name, joined]);
    } else if (lower === "class") {
      classes.push(value);
      if (!named.has(lower)) named.set(lower, [name, null]);
    } else if (lower === "style" || lower.startsWith("style:")) {
      const property = lower === "style" ? null : name.slice("style:".length);
      if (property !== null && !VALID_STYLE_PROPERTY.test(property)) {
        throw new TypeError(`Invalid style property ${JSON.stringify(property)}.`);
      }
      styles.push([property, value]);
      if (!named.has("style")) named.set("style", ["style", null]);
    } else {
      checkName(name);
      named.set(lower, [name, value]);
    }
  };

  for (const entry of entries) {
    if (entry instanceof Spread) {
      const source = entry.value;
      if (typeof source !== "object" || source === null) continue;
      for (const key of Object.keys(source)) {
        // Object.keys lists only own keys of this object, so the lookup cannot reach the prototype chain.
        add(key, (source as Record<string, unknown>)[key], entry.depth);
      }
    } else {
      add(entry[0], entry[1]);
    }
  }

  let out = "";
  for (const [lower, [name, value]] of named) {
    if (lower === "class") out += classAttr("", classes);
    else if (lower === "style") out += styleAttr("", styles);
    else {
      const rules = rulesOf(name);
      checkExecutable(name, rules, value);
      out += render(name, rules, value);
    }
  }
  return out;
}
