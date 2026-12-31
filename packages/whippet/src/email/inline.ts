/**
 * The style inliner of `renderEmail` (decision 0541). Most mail clients drop `<style>` elements or parts of them,
 * so rules whose selectors can be matched on the server are written into each element's `style` attribute. What
 * cannot be inlined (media queries such as dark mode, `:hover`, `@font-face`) stays in one `<style>` element for the
 * clients that read it. `var(--x)` is resolved from custom properties set on the element or its ancestors, since
 * few clients know custom properties.
 *
 * Supported selectors: type, `*`, `.class`, `#id`, `[attr]`, `[attr=value]`, `[attr~=value]`, `:root`, compounds of
 * these, and the descendant and child combinators. Anything else is left to the `<style>` element.
 */
import { decodeForCheck } from "../server/entities";
import { attribute, elements, setAttribute, type HtmlElement, type HtmlNode } from "./html";

interface Simple {
  readonly tag: string | null;
  readonly ids: readonly string[];
  readonly classes: readonly string[];
  readonly attributes: readonly { readonly name: string; readonly op: "" | "=" | "~="; readonly value: string }[];
  readonly root: boolean;
}

interface Selector {
  /** Compounds from left to right, each with the combinator that joins it to the one before (`" "` or `">"`). */
  readonly parts: readonly { readonly compound: Simple; readonly combinator: " " | ">" }[];
  readonly specificity: number;
}

interface Declaration {
  readonly property: string;
  readonly value: string;
  readonly important: boolean;
}

interface Rule {
  readonly selector: Selector;
  readonly declarations: readonly Declaration[];
  readonly order: number;
}

/**
 * The result of {@link splitCss}: rules to inline, and CSS that stays in a `<style>` element.
 *
 * @example
 * ```ts
 * const { rules, rest } = splitCss("p { color: red } @media (max-width: 600px) { p { font-size: 18px } }");
 * ```
 */
export interface SplitCss {
  readonly rules: readonly Rule[];
  readonly rest: string;
}

/** Splits on `separator` at the top level: not inside brackets, parentheses or quotes. */
function splitTop(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quote !== null) {
      if (char === "\\") i += 1;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    else if (char === separator && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/**
 * Parses declarations (`color: red; margin: 0 !important`).
 *
 * @example
 * ```ts
 * parseDeclarations("color: red"); // [{ property: "color", value: "red", important: false }]
 * ```
 */
export function parseDeclarations(text: string): Declaration[] {
  const out: Declaration[] = [];
  for (const part of splitTop(text, ";")) {
    const colon = part.indexOf(":");
    if (colon === -1) continue;
    const raw = part.slice(0, colon).trim();
    const property = raw.startsWith("--") ? raw : raw.toLowerCase();
    let value = part.slice(colon + 1).trim();
    const important = /!\s*important\s*$/i.test(value);
    if (important) value = value.replace(/\s*!\s*important\s*$/i, "");
    if (property === "" || value === "" || !/^-?-?[A-Za-z_][\w-]*$/.test(property)) continue;
    out.push({ property, value, important });
  }
  return out;
}

const COMPOUND =
  /^(\*|[a-zA-Z][a-zA-Z0-9-]*)?((?:\.[\w-]+|#[\w-]+|\[\s*[\w-]+\s*(?:~?=\s*(?:"[^"]*"|'[^']*'|[\w-]+)\s*)?\]|:root)*)$/;
const PIECE = /\.([\w-]+)|#([\w-]+)|\[\s*([\w-]+)\s*(?:(~?=)\s*(?:"([^"]*)"|'([^']*)'|([\w-]+))\s*)?\]|(:root)/g;

function parseCompound(text: string): Simple | null {
  const match = COMPOUND.exec(text);
  if (match === null || text === "") return null;
  const ids: string[] = [];
  const classes: string[] = [];
  const attributes: { name: string; op: "" | "=" | "~="; value: string }[] = [];
  let root = false;
  for (const piece of (match[2] ?? "").matchAll(PIECE)) {
    if (piece[1] !== undefined) classes.push(piece[1]);
    else if (piece[2] !== undefined) ids.push(piece[2]);
    else if (piece[3] !== undefined) {
      const op = piece[4] === "=" || piece[4] === "~=" ? piece[4] : "";
      attributes.push({ name: piece[3].toLowerCase(), op, value: piece[5] ?? piece[6] ?? piece[7] ?? "" });
    } else root = true;
  }
  const tag = match[1] === undefined || match[1] === "*" ? null : match[1].toLowerCase();
  return { tag, ids, classes, attributes, root };
}

/** Compounds and `>` of a selector, split on whitespace outside brackets and quotes. */
function selectorTokens(text: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let depth = 0;
  let quote: string | null = null;
  const end = (): void => {
    if (current !== "") tokens.push(current);
    current = "";
  };
  for (const char of text) {
    if (quote !== null) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "[") depth += 1;
    else if (char === "]") depth -= 1;
    else if (depth === 0 && /\s/.test(char)) {
      end();
      continue;
    } else if (depth === 0 && char === ">") {
      end();
      tokens.push(">");
      continue;
    }
    current += char;
  }
  end();
  return tokens;
}

/**
 * Parses a selector the inliner can match, or gives `null` for one it leaves to the `<style>` element.
 *
 * @example
 * ```ts
 * parseSelector(".card > p")?.specificity; // 11
 * parseSelector("a:hover"); // null
 * ```
 */
export function parseSelector(text: string): Selector | null {
  const tokens = selectorTokens(text);
  const parts: { compound: Simple; combinator: " " | ">" }[] = [];
  let combinator: " " | ">" = " ";
  for (const token of tokens) {
    if (token === ">") {
      if (parts.length === 0 || combinator === ">") return null;
      combinator = ">";
      continue;
    }
    const compound = parseCompound(token);
    if (compound === null) return null;
    parts.push({ compound, combinator });
    combinator = " ";
  }
  if (parts.length === 0 || combinator === ">") return null;
  let specificity = 0;
  for (const { compound } of parts) {
    specificity += compound.ids.length * 100;
    specificity += (compound.classes.length + compound.attributes.length + (compound.root ? 1 : 0)) * 10;
    specificity += compound.tag === null ? 0 : 1;
  }
  return { parts, specificity };
}

/** The end of the block that opens at `open` (a `{`), or the text's length when it is not closed. */
function blockEnd(css: string, open: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < css.length; i += 1) {
    const char = css[i];
    if (quote !== null) {
      if (char === "\\") i += 1;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return css.length;
}

/**
 * Splits a stylesheet into the rules that can be inlined and the CSS that stays in a `<style>` element. A rule
 * with several selectors is split per selector, so `p, a:hover { ... }` inlines for `p` and keeps the rest.
 *
 * @example
 * ```ts
 * splitCss("a:hover { color: red } p { margin: 0 }").rest; // "a:hover { color: red }"
 * ```
 */
export function splitCss(css: string): SplitCss {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: Rule[] = [];
  const rest: string[] = [];
  let at = 0;
  let order = 0;
  while (at < source.length) {
    const open = source.indexOf("{", at);
    const semicolon = source.indexOf(";", at);
    // `@import url(x);` and `@charset "utf-8";` end at a semicolon before any block.
    if (semicolon !== -1 && (open === -1 || semicolon < open) && source.slice(at, semicolon).trim().startsWith("@")) {
      rest.push(`${source.slice(at, semicolon).trim()};`);
      at = semicolon + 1;
      continue;
    }
    if (open === -1) break;
    const end = blockEnd(source, open);
    const prelude = source.slice(at, open).trim();
    const body = source.slice(open + 1, end);
    at = end + 1;
    if (prelude.startsWith("@")) {
      rest.push(`${prelude} {${body}}`);
      continue;
    }
    const declarations = parseDeclarations(body);
    const kept: string[] = [];
    for (const text of splitTop(prelude, ",")) {
      const selector = parseSelector(text);
      if (selector === null) kept.push(text.trim());
      else rules.push({ selector, declarations, order: (order += 1) });
    }
    if (kept.length > 0 && kept.join("") !== "") rest.push(`${kept.join(", ")} {${body}}`);
  }
  return { rules, rest: rest.join("\n") };
}

function hasClass(element: HtmlElement, name: string): boolean {
  return (attribute(element, "class") ?? "").split(/\s+/).includes(name);
}

function matchesCompound(element: HtmlElement, compound: Simple): boolean {
  if (compound.tag !== null && compound.tag !== element.tag) return false;
  if (compound.root && element.tag !== "html") return false;
  if (!compound.ids.every((id) => attribute(element, "id") === id)) return false;
  if (!compound.classes.every((name) => hasClass(element, name))) return false;
  return compound.attributes.every(({ name, op, value }) => {
    const actual = attribute(element, name);
    if (actual === undefined) return false;
    const text = decodeForCheck(actual ?? "");
    if (op === "") return true;
    if (op === "=") return text === value;
    return text.split(/\s+/).includes(value);
  });
}

function matches(element: HtmlElement, ancestors: readonly HtmlElement[], selector: Selector): boolean {
  const parts = selector.parts;
  const last = parts.at(-1);
  if (last === undefined || !matchesCompound(element, last.compound)) return false;
  // Right to left; a descendant combinator tries every remaining ancestor (enough for email-sized trees).
  const walk = (index: number, combinator: " " | ">", above: number): boolean => {
    if (index < 0) return true;
    const part = parts[index];
    if (part === undefined) return true;
    for (let i = above; i >= 0; i -= 1) {
      const candidate = ancestors[i];
      if (candidate !== undefined && matchesCompound(candidate, part.compound)) {
        if (walk(index - 1, part.combinator, i - 1)) return true;
      }
      if (combinator === ">") return false;
    }
    return false;
  };
  return walk(parts.length - 2, last.combinator, ancestors.length - 1);
}

function resolveVars(value: string, vars: ReadonlyMap<string, string>, depth = 0): string {
  if (depth > 8 || !value.includes("var(")) return value;
  const replaced = value.replace(
    /var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g,
    (_, name: string, fallback?: string) => {
      const found = vars.get(name);
      return found ?? fallback?.trim() ?? "";
    },
  );
  return resolveVars(replaced, vars, depth + 1);
}

function styleText(declarations: ReadonlyMap<string, string>): string {
  return [...declarations].map(([property, value]) => `${property}: ${value}`).join("; ");
}

/**
 * Inlines `rules` into the elements of `nodes` (changed in place). Declarations apply in cascade order:
 * specificity, then source order, with `!important` last, and an element's own `style` attribute wins over every
 * rule that is not important. Custom properties inherit, and `var()` is replaced by their values.
 *
 * @example
 * ```ts
 * const tree = parseHtml('<p class="lead">Hi</p>');
 * inlineRules(tree, splitCss(".lead { color: teal }").rules);
 * writeHtml(tree); // '<p class="lead" style="color: teal">Hi</p>'
 * ```
 */
export function inlineRules(nodes: HtmlNode[], rules: readonly Rule[]): void {
  const inherited = new Map<HtmlElement, ReadonlyMap<string, string>>();
  for (const { element, ancestors } of elements(nodes)) {
    const matched = rules
      .filter((rule) => matches(element, ancestors, rule.selector))
      .flatMap((rule) =>
        rule.declarations.map((declaration) => ({ declaration, weight: rule.selector.specificity, order: rule.order })),
      );
    const own = attribute(element, "style");
    const inline = own === undefined || own === null ? [] : parseDeclarations(decodeForCheck(own));
    const cascade = [
      ...matched
        .filter((entry) => !entry.declaration.important)
        .sort((a, b) => a.weight - b.weight || a.order - b.order),
      ...inline
        .filter((declaration) => !declaration.important)
        .map((declaration) => ({ declaration, weight: 0, order: 0 })),
      ...matched
        .filter((entry) => entry.declaration.important)
        .sort((a, b) => a.weight - b.weight || a.order - b.order),
      ...inline
        .filter((declaration) => declaration.important)
        .map((declaration) => ({ declaration, weight: 0, order: 0 })),
    ];
    const parent = ancestors.at(-1);
    const vars = new Map(parent === undefined ? [] : (inherited.get(parent) ?? []));
    const result = new Map<string, string>();
    for (const { declaration } of cascade) {
      if (declaration.property.startsWith("--")) vars.set(declaration.property, declaration.value);
      else {
        // Re-inserting moves the property to the end, so the written order follows the cascade.
        result.delete(declaration.property);
        result.set(declaration.property, declaration.value);
      }
    }
    inherited.set(element, vars);
    if (result.size === 0) {
      if (own !== undefined) element.attributes = element.attributes.filter(([name]) => name !== "style");
      continue;
    }
    for (const [property, value] of result) result.set(property, resolveVars(value, vars));
    setAttribute(element, "style", styleText(result).replace(/&/g, "&amp;"));
  }
}
