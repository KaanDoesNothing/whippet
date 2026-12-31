/**
 * Which auto-importable names a template uses without declaring them (decision 0446). The answer comes from the
 * template's shadow, the TypeScript module `whippet check` type-checks, which holds every expression, component
 * call and declaration of the template in scope order. A name counts as used when it appears there as a value
 * reference; it counts as declared when anything binds it (an `@import`, a prop, a `@let`, a parameter, a local
 * component), and a declared name is never auto-imported, so explicit code always wins.
 */
import { parse } from "../compiler/parser";
import { shadow } from "../compiler/shadow";
import { eachChild, parseModule, type AstNode } from "../compiler/ts";

/** Fields whose identifiers bind names rather than read them. */
const BINDING_KEYS = new Set(["id", "params", "param", "local"]);

/** Fields that hold names which neither bind nor read a value: `import { a as b }`, labels, `import.meta`. */
const NAME_KEYS = new Set(["imported", "exported", "label", "meta"]);

/** Node types whose `key` or `property` is a name, not a reference, unless `computed`. */
const NAMED_MEMBERS = new Set(["MemberExpression", "Property", "MethodDefinition", "PropertyDefinition"]);

function walk(
  node: AstNode,
  key: string,
  parent: AstNode | null,
  binding: boolean,
  out: { readonly used: Set<string>; readonly bound: Set<string> },
): void {
  // Types never need a value import, and the shadow's own declarations (`declare function $$props`) are not code.
  if (node.type.startsWith("TS") && !/^TS(?:As|NonNull|Satisfies|Instantiation)Expression$/.test(node.type)) return;
  if (node.type === "Identifier" && typeof node.name === "string") {
    const named =
      parent !== null &&
      NAMED_MEMBERS.has(parent.type) &&
      (key === "property" || key === "key") &&
      parent.computed !== true &&
      // `{ Card }` is shorthand: its key is also a reference.
      parent.shorthand !== true;
    if (binding) out.bound.add(node.name);
    else if (!named) out.used.add(node.name);
    return;
  }
  eachChild(node, (child, childKey) => {
    if (NAME_KEYS.has(childKey)) return;
    const inPattern = binding || (BINDING_KEYS.has(childKey) && node.type !== "AssignmentPattern");
    // In `a = b` inside a pattern, only `a` binds.
    const childBinding = node.type === "AssignmentPattern" ? binding && childKey === "left" : inPattern;
    walk(child, childKey, node, childBinding, out);
  });
}

/**
 * The names out of `candidates` that a shadow module reads without declaring them.
 *
 * @example
 * ```ts
 * freeNamesInShadow("$$props(Card, {});\nformatDate(x);", new Set(["Card", "formatDate", "Badge"]));
 * // ["Card", "formatDate"]
 * ```
 */
export function freeNamesInShadow(code: string, candidates: ReadonlySet<string>): string[] {
  if (candidates.size === 0) return [];
  const program = parseModule(code);
  if (program === null) return [];
  const out = { used: new Set<string>(), bound: new Set<string>() };
  walk(program, "", null, false, out);
  return [...candidates].filter((name) => out.used.has(name) && !out.bound.has(name)).sort();
}

/**
 * The names out of `candidates` that a `.whip` source uses without declaring them. A file that does not parse
 * gives what can still be read; the compiler reports its errors.
 *
 * @example
 * ```ts
 * usedFreeNames("Card(title=\"Hi\")\n", "app/pages/index.whip", new Set(["Card"])); // ["Card"]
 * ```
 */
export function usedFreeNames(source: string, filename: string, candidates: ReadonlySet<string>): string[] {
  if (candidates.size === 0) return [];
  // Cheap first: a candidate that does not even occur in the text cannot be used.
  const present = new Set([...candidates].filter((name) => source.includes(name)));
  if (present.size === 0) return [];
  const parsed = parse(source, filename);
  return freeNamesInShadow(shadow(parsed.file, source, { filename }).code, present);
}
