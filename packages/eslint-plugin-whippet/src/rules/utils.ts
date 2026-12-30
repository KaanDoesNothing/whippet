/**
 * Small helpers shared by several rules.
 */
import { isEsNode, type EsNode } from "../parser/es-node";
import {
  WHIP_VISITOR_KEYS,
  type WhipAttribute,
  type WhipAttributeNode,
  type WhipNode,
  type WhipNodes,
  type WhipTemplate,
} from "../parser/nodes";

/**
 * The attribute `name` (case-insensitive, as HTML is), or `undefined`.
 *
 * @example
 * ```ts
 * findAttribute(element.attributes, "type")?.value;
 * ```
 */
export function findAttribute(attributes: readonly WhipAttributeNode[], name: string): WhipAttribute | undefined {
  const lower = name.toLowerCase();
  return attributes.find((a): a is WhipAttribute => a.type === "WhipAttribute" && a.name.toLowerCase() === lower);
}

/**
 * True when the list has a `{...spread}`, which may set any attribute.
 *
 * @example
 * ```ts
 * if (hasSpread(element.attributes)) return;
 * ```
 */
export function hasSpread(attributes: readonly WhipAttributeNode[]): boolean {
  return attributes.some((a) => a.type === "WhipSpread");
}

/**
 * The text of an attribute value without expressions, or `null` when it has any.
 *
 * @example
 * ```ts
 * staticText(attribute.value); // "card" for class="card"
 * ```
 */
export function staticText(value: WhipTemplate | EsNode | null): string | null {
  if (value === null || !isTemplate(value)) return null;
  let text = "";
  for (const part of value.parts) {
    if (typeof part !== "string") return null;
    text += part;
  }
  return text;
}

function isTemplate(value: WhipTemplate | EsNode): value is WhipTemplate {
  return value.type === "WhipTemplate";
}

function isWhipType(type: string): type is keyof WhipNodes {
  return Object.hasOwn(WHIP_VISITOR_KEYS, type);
}

/**
 * Every template node under `node` (not the node itself), stopping at embedded TypeScript.
 *
 * @example
 * ```ts
 * descendants(label).some((n) => n.type === "WhipElement" && n.name === "input");
 * ```
 */
export function descendants(node: WhipNode): WhipNode[] {
  const result: WhipNode[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!isEsNode(value) || !isWhipType(value.type)) return;
    // `isWhipType` proved that the node has a template node type, and every such node is a `WhipNode`.
    const whip = value as unknown as WhipNode;
    result.push(whip);
    walkChildren(whip);
  };
  const walkChildren = (parent: WhipNode): void => {
    for (const key of WHIP_VISITOR_KEYS[parent.type]) visit((parent as unknown as Record<string, unknown>)[key]); // Visitor keys name fields of the node.
  };
  walkChildren(node);
  return result;
}

/**
 * The range to delete when removing `attribute` from `list`: with the space before it, or after it when it
 * comes first, so the remaining attributes stay separated by one space.
 *
 * @example
 * ```ts
 * fixer.removeRange(removalRange(element.attributes, duplicate));
 * ```
 */
export function removalRange(list: readonly WhipAttributeNode[], attribute: WhipAttributeNode): [number, number] {
  const index = list.indexOf(attribute);
  const previous = list[index - 1];
  if (previous !== undefined) return [previous.range[1], attribute.range[1]];
  const next = list[index + 1];
  if (next !== undefined) return [attribute.range[0], next.range[0]];
  return attribute.range;
}

/**
 * Splits an identifier into lower-case words: `apiKey` and `API_KEY` both give `["api", "key"]`.
 *
 * @example
 * ```ts
 * words("resetToken"); // ["reset", "token"]
 * ```
 */
export function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== "")
    .map((word) => word.toLowerCase());
}
