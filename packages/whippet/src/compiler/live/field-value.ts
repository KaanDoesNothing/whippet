/**
 * The server-rendered value of a `select` or `textarea` bound to server state (decision 0321). Neither can show
 * its value with a `value` attribute, so the server marks the matching `option` as `selected` and writes a
 * textarea's value as its text. The runtime resets a bound field to what the server rendered after every morph,
 * and a page without JavaScript shows only what the server rendered, so both must carry the state's value.
 */
import type { Attribute, Code, Element, Template } from "../ast";
import { tagName } from "../codegen/html";
import { bindingPath } from "./markup";

const parenthesize = (code: string) => `(${code}${code.includes("//") ? "\n" : ""})`;

/** Reads `form.role` as `form?.role`, so a field inside `@if form` or after it never throws while rendering. */
function readPath(path: readonly string[]): string {
  return path.join("?.");
}

/** The `data-w-bind` entries `liveElement` or the client plan wrote: `value:form.role checked:agree`. */
function writtenBindings(element: Element): string[] {
  const attribute = element.attributes.find(
    (a): a is Attribute => a.kind === "Attribute" && a.name === "data-w-bind" && a.value?.kind === "Template",
  );
  const parts = attribute?.value?.kind === "Template" ? attribute.value.parts : [];
  return parts.flatMap((part) => (typeof part === "string" ? part.split(" ") : []));
}

/**
 * The expression that reads the server state a `select` or `textarea` binds with `bind:value`, or `null` when it
 * binds nothing in `bound` (the paths of {@link boundPaths}). Works before and after the client plan rewrote the
 * binding into `data-w-bind`.
 *
 * @example
 * ```ts
 * boundValue(select, new Set(["form.role"])); // "form?.role"
 * ```
 */
export function boundValue(element: Element, bound: ReadonlySet<string>): string | null {
  const tag = tagName(element.name).toLowerCase();
  if (tag !== "select" && tag !== "textarea") return null;
  for (const attribute of element.attributes) {
    if (attribute.kind !== "Binding" || attribute.property !== "value") continue;
    const path = bindingPath(attribute.target);
    if (path !== null && bound.has(path.join("."))) return readPath(path);
  }
  for (const entry of writtenBindings(element)) {
    const path = entry.startsWith("value:") ? entry.slice("value:".length) : null;
    if (path !== null && bound.has(path)) return readPath(path.split("."));
  }
  return null;
}

function templateCode(template: Template): string {
  const parts = template.parts.map((part) =>
    typeof part === "string" ? JSON.stringify(part) : `$w.str(${parenthesize(part.code)})`,
  );
  return parts.length === 0 ? '""' : parts.join(" + ");
}

/** The option's value as code: its `value` attribute, or else its text, as the browser would take it. */
function optionValue(option: Element): string | null {
  for (const attribute of option.attributes) {
    if (attribute.kind === "Spread") return null;
    if (attribute.kind !== "Attribute" || attribute.name !== "value") continue;
    if (attribute.value === null) return '""';
    return attribute.value.kind === "Code"
      ? `$w.str(${parenthesize(attribute.value.code)})`
      : templateCode(attribute.value);
  }
  if (option.children.length === 0 || option.children.some((child) => child.kind !== "Text")) return null;
  const templates = option.children.flatMap((child) => (child.kind === "Text" ? [child.content] : []));
  // The browser takes an option's text with its white space collapsed and trimmed.
  const parts = templates.flatMap((template, i) => (i === 0 ? template.parts : [" ", ...template.parts]));
  if (parts.every((part) => typeof part === "string"))
    return JSON.stringify(parts.join("").replace(/\s+/g, " ").trim());
  const texts = templates.map((template) => `(${templateCode(template)})`);
  return `(${texts.join(' + " " + ')}).replace(/\\s+/g, " ").trim()`;
}

/**
 * An `option` with `selected` set when its value is the bound value `bound`, unless it sets `selected` itself or
 * its value cannot be known (a spread, or content other than text).
 *
 * @example
 * ```ts
 * withSelected(option, "role"); // option(value="admin" selected={$w.selected(role, "admin")})
 * ```
 */
export function withSelected(option: Element, bound: string): Element {
  if (tagName(option.name).toLowerCase() !== "option") return option;
  if (option.attributes.some((a) => a.kind === "Attribute" && a.name === "selected")) return option;
  const value = optionValue(option);
  if (value === null) return option;
  const code: Code = {
    kind: "Code",
    code: `$w.selected(${parenthesize(bound)}, ${value})`,
    span: option.span,
    lineStarts: [option.span.start.offset],
  };
  const selected: Attribute = { kind: "Attribute", name: "selected", value: code, span: option.span };
  return { ...option, attributes: [...option.attributes, selected] };
}
