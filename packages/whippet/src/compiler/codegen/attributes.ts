/**
 * Code generation for element attributes and component props.
 *
 * Literal attributes become part of the static HTML. Dynamic ones call the runtime, which applies the
 * value rules and escapes by context. An element with a spread hands all its attributes to `$w.attrs`,
 * because only at runtime is it known which names the spread sets.
 */
import type { Attribute, AttributeNode, Code, Element, Template } from "../ast";
import { attributeLiteral } from "./html";
import { expr, html, js, type Writer } from "./writer";

type Value = Template | Code;

function isLiteral(value: Value): value is Template {
  return value.kind === "Template" && value.parts.every((part) => typeof part === "string");
}

/** The literal text of a template without interpolation. */
function literalOf(template: Template): string {
  return template.parts.filter((part) => typeof part === "string").join("");
}

/** `$w.text([...], [...])` for an interpolated quoted value. */
function textCall(template: Template): string {
  const statics: string[] = [];
  const values: string[] = [];
  let current = "";
  for (const part of template.parts) {
    if (typeof part === "string") current += part;
    else {
      statics.push(JSON.stringify(attributeLiteral(current)));
      values.push(js(part));
      current = "";
    }
  }
  statics.push(JSON.stringify(attributeLiteral(current)));
  return `$w.text([${statics.join(", ")}], [${values.join(", ")}])`;
}

/** A dynamic attribute value as an operand: code as written, templates as `$w.text`. */
function dynamicValue(value: Value): string {
  return value.kind === "Code" ? js(value) : textCall(value);
}

/** A literal attribute, with the bare and `aria-*`/`data-*` rules applied at compile time. */
function literalAttribute(name: string, value: Template | null): string {
  if (value !== null) return ` ${name}="${attributeLiteral(literalOf(value))}"`;
  const lower = name.toLowerCase();
  return lower.startsWith("aria-") || lower.startsWith("data-") ? ` ${name}="true"` : ` ${name}`;
}

function toggle(className: string, condition: Code): string {
  return `${js(condition)} ? ${JSON.stringify(className)} : null`;
}

const PLAIN_CLASS = /^[\w-]+$/;

/**
 * Writes a class attribute of literal classes and toggles without a runtime call, when that gives what
 * `$w.classAttr` would (decision 0810): the toggles' names are plain, differ from each other and from the literal
 * classes, so nothing is deduplicated or escaped. With literal classes the attribute is always written and each toggle
 * adds ` name`; a single toggle alone writes the whole attribute or nothing. Returns false, writing nothing, otherwise.
 */
function inlineToggles(
  w: Writer,
  classHtml: string,
  toggles: readonly { readonly className: string; readonly expression: Code }[],
): boolean {
  const statics = classHtml === "" ? [] : classHtml.split(" ");
  const names = toggles.map((item) => item.className);
  const distinct = new Set([...statics, ...names]).size === statics.length + names.length;
  if (!distinct || !names.every((name) => PLAIN_CLASS.test(name))) return false;
  if (statics.length === 0) {
    const only = toggles.length === 1 ? toggles[0] : undefined;
    if (only === undefined) return false;
    expr(w, `(${js(only.expression)} ? ${JSON.stringify(` class="${only.className}"`)} : "")`);
    return true;
  }
  html(w, ` class="${classHtml}`);
  for (const item of toggles) expr(w, `(${js(item.expression)} ? ${JSON.stringify(` ${item.className}`)} : "")`);
  html(w, '"');
  return true;
}

/** Attributes for an element without a spread. Class and style parts merge into one attribute each. */
function emitPlain(w: Writer, element: Element): void {
  const classLiterals: string[] = element.classes.map((name) => attributeLiteral(name));
  // Decision 0007: shorthand, then the class value, then toggles, whatever order they are written in.
  const classValues: string[] = [];
  const toggles: string[] = [];
  const toggleNodes: { readonly className: string; readonly expression: Code }[] = [];
  const styleLiterals: string[] = [];
  const styleEntries: string[] = [];
  // Output order: shorthand class and id first, then attributes as written; merged class and style sit
  // where their first part appears.
  type Slot = "class" | "style" | { readonly html: string } | { readonly js: string };
  const order: Slot[] = [];
  const place = (slot: "class" | "style"): void => {
    if (!order.includes(slot)) order.push(slot);
  };
  if (element.classes.length > 0) place("class");
  if (element.id !== null) order.push({ html: ` id="${attributeLiteral(element.id)}"` });

  for (const attribute of element.attributes) {
    switch (attribute.kind) {
      case "Attribute":
        plainAttribute(attribute);
        break;
      case "ClassToggle":
        toggles.push(toggle(attribute.className, attribute.expression));
        toggleNodes.push(attribute);
        place("class");
        break;
      case "StyleProperty":
        if (isLiteral(attribute.value)) {
          styleLiterals.push(`${attribute.property}: ${attributeLiteral(literalOf(attribute.value))}`);
        } else {
          styleEntries.push(`[${JSON.stringify(attribute.property)}, ${dynamicValue(attribute.value)}]`);
        }
        place("style");
        break;
      default:
        // Spreads take the other path; on: and bind: were reported by analysis.
        break;
    }
  }

  function plainAttribute(attribute: Attribute): void {
    const { name, value } = attribute;
    if (name === "class") {
      if (value !== null && isLiteral(value)) classLiterals.push(attributeLiteral(literalOf(value)));
      else if (value !== null) classValues.push(dynamicValue(value));
      place("class");
    } else if (name === "style") {
      if (value !== null && isLiteral(value)) styleLiterals.push(attributeLiteral(literalOf(value)).trim());
      else if (value !== null) styleEntries.push(`[null, ${dynamicValue(value)}]`);
      place("style");
    } else if (value === null || isLiteral(value)) {
      order.push({ html: literalAttribute(name, value) });
    } else {
      order.push({ js: `$w.attr(${JSON.stringify(name)}, ${dynamicValue(value)})` });
    }
  }

  // Duplicates are removed, first one wins (decision 0007); the runtime does the same for dynamic parts.
  const classHtml = [...new Set(classLiterals.flatMap((part) => part.split(/\s+/)))]
    .filter((part) => part !== "")
    .join(" ");
  const classParts = [...classValues, ...toggles];
  const styleHtml = styleLiterals
    .map((part) => part.replace(/;\s*$/, ""))
    .filter((part) => part !== "")
    .join("; ");
  for (const slot of order) {
    if (slot === "class") {
      if (classParts.length === 0) html(w, classHtml === "" ? "" : ` class="${classHtml}"`);
      else if (classValues.length > 0 || !inlineToggles(w, classHtml, toggleNodes))
        expr(w, `$w.classAttr(${JSON.stringify(classHtml)}, [${classParts.join(", ")}])`);
    } else if (slot === "style") {
      if (styleEntries.length === 0) html(w, styleHtml === "" ? "" : ` style="${styleHtml}"`);
      else expr(w, `$w.styleAttr(${JSON.stringify(styleHtml)}, [${styleEntries.join(", ")}])`);
    } else if ("html" in slot) html(w, slot.html);
    else expr(w, slot.js);
  }
}

function lit(text: string): string {
  return `$w.lit(${JSON.stringify(attributeLiteral(text))})`;
}

/** One entry for `$w.attrs`. */
function spreadEntry(attribute: AttributeNode): string | null {
  switch (attribute.kind) {
    case "Attribute": {
      const { name, value } = attribute;
      const operand = value === null ? "true" : isLiteral(value) ? lit(literalOf(value)) : dynamicValue(value);
      return `[${JSON.stringify(name)}, ${operand}]`;
    }
    case "Spread":
      return `$w.spread(${js(attribute.expression)}, $$p)`;
    case "ClassToggle":
      return `["class", ${toggle(attribute.className, attribute.expression)}]`;
    case "StyleProperty": {
      const value = isLiteral(attribute.value) ? lit(literalOf(attribute.value)) : dynamicValue(attribute.value);
      return `[${JSON.stringify(`style:${attribute.property}`)}, ${value}]`;
    }
    default:
      return null;
  }
}

/**
 * Writes an element's attributes, including each leading space.
 *
 * @example
 * ```ts
 * emitAttributes(w, element); // ' class="panel" method="post"' for form.panel(method="post")
 * ```
 */
export function emitAttributes(w: Writer, element: Element): void {
  if (!element.attributes.some((attribute) => attribute.kind === "Spread")) {
    emitPlain(w, element);
    return;
  }
  const entries: string[] = [];
  if (element.classes.length > 0) entries.push(`["class", ${lit(element.classes.join(" "))}]`);
  if (element.id !== null) entries.push(`["id", ${lit(element.id)}]`);
  // Toggles go last, so classes merge in the order of decision 0007.
  const ordered = [
    ...element.attributes.filter((attribute) => attribute.kind !== "ClassToggle"),
    ...element.attributes.filter((attribute) => attribute.kind === "ClassToggle"),
  ];
  for (const attribute of ordered) {
    const entry = spreadEntry(attribute);
    if (entry !== null) entries.push(entry);
  }
  if (w.pieces === null) {
    expr(w, `$w.attrs([${entries.join(", ")}])`);
    return;
  }
  // A client block joins runtime attributes with a piece of its own, `$wj` (decision 0682).
  w.pieces.add("spread");
  expr(w, `$w.attrs([${entries.join(", ")}], $wj)`);
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * An object literal key. `__proto__` is written as a computed key, because as a plain key it would set
 * the prototype instead of a prop.
 *
 * @example
 * ```ts
 * propKey("aria-label"); // '"aria-label"'
 * ```
 */
export function propKey(name: string): string {
  if (name === "__proto__") return `["__proto__"]`;
  return IDENTIFIER.test(name) ? name : JSON.stringify(name);
}

/** A prop value: bare means `true`, quoted text is a plain string (not HTML), code is passed as is. */
function propValue(value: Value | null): string {
  if (value === null) return "true";
  if (value.kind === "Code") return js(value);
  if (value.parts.length === 0) return '""';
  return value.parts
    .map((part) => (typeof part === "string" ? JSON.stringify(part) : `$w.str(${js(part)})`))
    .join(" + ");
}

/**
 * The props object for a component call, as an object literal. Later props replace earlier ones, as in
 * an object spread.
 *
 * @example
 * ```ts
 * componentProps(call.attributes); // '{ label: "Orders", value: (count) }'
 * ```
 */
export function componentProps(attributes: readonly AttributeNode[]): string {
  const entries: string[] = [];
  for (const attribute of attributes) {
    if (attribute.kind === "Attribute") {
      entries.push(`${propKey(attribute.name)}: ${propValue(attribute.value)}`);
    } else if (attribute.kind === "Spread") {
      entries.push(`...${js(attribute.expression)}`);
    }
  }
  return entries.length === 0 ? "{}" : `{ ${entries.join(", ")} }`;
}
