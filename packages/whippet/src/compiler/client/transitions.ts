/**
 * The rules of `transition:`, `in:`, `out:` and `animate:flip` (decisions 0012, 0350 and 0351) that need no scope:
 * the name must be a built-in, `css` or `use`; options are an object literal with known keys; `css` takes a
 * literal class prefix and `use` a value in braces; one transition per direction; `animate:flip` only on an item
 * of a keyed `@for`. Where the options run (server or browser) is decided by the markup walk, like any value.
 */
import type { Animate, AttributeNode, Code, Transition } from "../ast";
import { closest } from "../parse/suggest";
import { isNode, parseCode, type AstNode } from "../ts";
import { referenceSpan, report, type LiveCheck } from "../live/check-server";

/** Options every built-in takes. */
const COMMON = ["duration", "delay", "easing", "reducedMotion"] as const;

/**
 * The built-in transitions and the options of each beyond {@link COMMON}. The runtime implements the same names
 * (`src/client/animate/builtins.ts`); a test keeps the two lists equal.
 *
 * @example
 * ```ts
 * Object.keys(BUILT_IN_TRANSITIONS); // ["fade", "slide", "scale", "fly", "blur"]
 * ```
 */
export const BUILT_IN_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  fade: [],
  slide: ["axis"],
  scale: ["start", "opacity"],
  fly: ["x", "y", "opacity"],
  blur: ["amount", "opacity"],
};

/** The options of `animate:flip`. */
const FLIP_OPTIONS = ["duration", "delay", "easing"] as const;

/** Every name `transition:` accepts, for suggestions. */
const NAMES = [...Object.keys(BUILT_IN_TRANSITIONS), "css", "use"];

/** What a checked transition carries into the plan: options to compile, or nothing more to check. */
export type CheckedMotion =
  | { readonly kind: "options"; readonly code: Code | null }
  | { readonly kind: "server"; readonly code: Code }
  | { readonly kind: "css"; readonly prefix: string }
  | null;

/**
 * The attribute a direction writes.
 *
 * @example
 * ```ts
 * motionAttribute("in"); // "data-w-in"
 * ```
 */
export function motionAttribute(direction: Transition["direction"]): string {
  return direction === "both" ? "data-w-transition" : direction === "in" ? "data-w-in" : "data-w-out";
}

/** The key of a property in an object literal, or `null` for a computed key, a spread or a method. */
function keyOf(property: AstNode): string | null {
  if (property.type !== "Property" || property.computed === true || property.method === true) return null;
  const key = property.key;
  if (!isNode(key)) return null;
  if (key.type === "Identifier" && typeof key.name === "string") return key.name;
  if (key.type === "Literal" && typeof key.value === "string") return key.value;
  return null;
}

/** Checks that `code` is an object literal with only `allowed` keys. Returns false when it reported. */
function checkOptions(c: LiveCheck, code: Code, allowed: readonly string[], what: string, example: string): boolean {
  const node = parseCode(code.code, "expression");
  // A syntax error was reported by the parser already.
  if (node === null) return false;
  if (node.type !== "ObjectExpression") {
    report(
      c,
      "WHIP3019",
      `The options of \`${what}\` must be an object literal.`,
      code.span,
      `Write the options in place, as in \`${what}={${example}}\`; a value may come from a variable: \`{ duration: speed }\`.`,
    );
    return false;
  }
  let ok = true;
  const properties = Array.isArray(node.properties) ? (node.properties as unknown[]).filter(isNode) : [];
  for (const property of properties) {
    const key = keyOf(property);
    if (key === null) {
      report(
        c,
        "WHIP3019",
        `The options of \`${what}\` need plain names, so the compiler can check them.`,
        referenceSpan(c, code, property),
        `Write each option by name, as in \`${example}\`.`,
      );
      ok = false;
    } else if (!allowed.includes(key)) {
      const guess = closest(key, allowed);
      report(
        c,
        "WHIP3019",
        `\`${what}\` has no option \`${key}\`.`,
        referenceSpan(c, code, property),
        guess === null
          ? `Its options are ${allowed.map((name) => `\`${name}\``).join(", ")}.`
          : `Did you mean \`${guess}\`?`,
      );
      ok = false;
    }
  }
  return ok;
}

/** Literal text of a quoted value, or `null` when it interpolates. */
function literalText(attribute: Transition): string | null {
  const value = attribute.value;
  if (value?.kind !== "Template") return null;
  return value.parts.every((part) => typeof part === "string") ? value.parts.join("") : null;
}

/**
 * Checks one `transition:`, `in:` or `out:` attribute on an element and says what the plan needs from it.
 * Returns `null` after reporting a problem.
 *
 * @example
 * ```ts
 * checkTransition(c, attribute); // { kind: "options", code: null } for `transition:fade`
 * ```
 */
export function checkTransition(c: LiveCheck, attribute: Transition): CheckedMotion {
  const what = `${attribute.direction === "both" ? "transition" : attribute.direction}:${attribute.name}`;
  const { name, value } = attribute;
  if (name === "css") {
    const prefix = literalText(attribute);
    if (prefix === null || !/^-?[A-Za-z_][\w-]*$/.test(prefix)) {
      report(
        c,
        "WHIP3019",
        `\`${what}\` needs a class prefix in quotes.`,
        attribute.span,
        `Write \`${what}="toast"\`: the element gets \`toast-enter-from\`, \`toast-enter-active\` and the other classes.`,
      );
      return null;
    }
    return { kind: "css", prefix };
  }
  if (name === "use") {
    if (value?.kind !== "Code") {
      report(
        c,
        "WHIP3019",
        `\`${what}\` needs a transition in braces.`,
        attribute.span,
        `Write \`${what}={wiggle}\` with \`export const wiggle = defineTransition({ ... })\` from whippet-lang/client.`,
      );
      return null;
    }
    return { kind: "server", code: value };
  }
  const extra = BUILT_IN_TRANSITIONS[name];
  if (extra === undefined) {
    const guess = closest(name, NAMES);
    report(
      c,
      "WHIP3017",
      `\`${name}\` is not a transition.`,
      attribute.nameSpan,
      guess === null
        ? 'Use a built-in (`fade`, `slide`, `scale`, `fly`, `blur`), `css="prefix"` for CSS classes, or `use={...}` for your own.'
        : `Did you mean \`${guess}\`?`,
    );
    return null;
  }
  if (value === null) return { kind: "options", code: null };
  if (value.kind !== "Code") {
    report(
      c,
      "WHIP3019",
      `\`${what}\` takes options in braces.`,
      attribute.span,
      `Write \`${what}={{ duration: 200 }}\`.`,
    );
    return null;
  }
  return checkOptions(c, value, [...COMMON, ...extra], what, "{ duration: 200 }")
    ? { kind: "options", code: value }
    : null;
}

/**
 * Checks `animate:flip` and returns its options (or `null` when bare), or `false` after reporting a problem.
 * `keyed` says whether the element is an item of a `@for` with a key.
 *
 * @example
 * ```ts
 * checkAnimate(c, attribute, true); // null for a bare `animate:flip`
 * ```
 */
export function checkAnimate(c: LiveCheck, attribute: Animate, keyed: boolean): Code | null | false {
  if (attribute.name !== "flip") {
    const guess = closest(attribute.name, ["flip"]);
    report(
      c,
      "WHIP3017",
      `\`animate:${attribute.name}\` is not an animation.`,
      attribute.nameSpan,
      guess === null ? "The only one is `animate:flip`." : `Did you mean \`${guess}\`?`,
    );
    return false;
  }
  if (!keyed) {
    report(
      c,
      "WHIP3018",
      "`animate:flip` moves the items of a keyed `@for`, so it belongs on an element directly inside one.",
      attribute.span,
      "Put it on the item's element and give the loop a key: `@for item in items key item.id`.",
    );
    return false;
  }
  if (attribute.options === null) return null;
  return checkOptions(c, attribute.options, FLIP_OPTIONS, "animate:flip", "{ duration: 200 }")
    ? attribute.options
    : false;
}

/**
 * Reports a second transition for the same direction on one element: `transition:` covers both `in:` and `out:`.
 *
 * @example
 * ```ts
 * checkDuplicateMotion(c, element.attributes);
 * ```
 */
export function checkDuplicateMotion(c: LiveCheck, attributes: readonly AttributeNode[]): void {
  const taken = new Set<string>();
  for (const attribute of attributes) {
    if (attribute.kind !== "Transition" && attribute.kind !== "Animate") continue;
    const directions =
      attribute.kind === "Animate" ? ["flip"] : attribute.direction === "both" ? ["in", "out"] : [attribute.direction];
    if (directions.some((direction) => taken.has(direction))) {
      report(
        c,
        "WHIP3018",
        attribute.kind === "Animate"
          ? "This element already has `animate:`."
          : "This element already has a transition for this direction.",
        attribute.span,
        "Use `transition:` for both ways, or `in:` and `out:` for different ones, not both.",
      );
    }
    for (const direction of directions) taken.add(direction);
  }
}

/**
 * Reports a transition or `animate:` on a component call: a component has no element of its own to animate.
 *
 * @example
 * ```ts
 * motionOnComponent(c, attribute);
 * ```
 */
export function motionOnComponent(c: LiveCheck, attribute: Transition | Animate): void {
  report(
    c,
    "WHIP3018",
    `${attribute.kind === "Animate" ? "`animate:`" : "A transition"} applies only to elements, and a component call is not one.`,
    attribute.span,
    "Put it on an element inside the component, or wrap the call in an element that has it.",
  );
}
