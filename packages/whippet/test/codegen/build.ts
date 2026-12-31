/**
 * Builders for hand-written syntax trees, so code generation is tested without the parser.
 * Spans are all zero unless a test needs real positions.
 */
import type {
  AttributeNode,
  Code,
  ComponentCall,
  Element,
  File,
  MarkupNode,
  Prop,
  Template,
  Text,
} from "../../src/compiler/ast";
import type { Span } from "../../src/compiler/diagnostics";

export const SPAN: Span = {
  start: { offset: 0, line: 1, column: 1 },
  end: { offset: 0, line: 1, column: 1 },
};

/** A span covering `[start, end)` of a one-line source. */
export function at(start: number, end: number): Span {
  return {
    start: { offset: start, line: 1, column: start + 1 },
    end: { offset: end, line: 1, column: end + 1 },
  };
}

export function code(text: string, start = 0): Code {
  return { kind: "Code", code: text, span: at(start, start + text.length), lineStarts: [start] };
}

export function tpl(...parts: (string | Code)[]): Template {
  return { kind: "Template", parts, span: SPAN };
}

export function text(...parts: (string | Code)[]): Text {
  return { kind: "Text", source: "pipe", content: tpl(...parts), span: SPAN };
}

export function attr(name: string, value: Template | Code | string | null = null): AttributeNode {
  return { kind: "Attribute", name, value: typeof value === "string" ? tpl(value) : value, span: SPAN };
}

export function el(
  name: string,
  options: {
    classes?: string[];
    id?: string;
    attrs?: AttributeNode[];
    children?: MarkupNode[];
  } = {},
): Element {
  return {
    kind: "Element",
    name,
    nameSpan: SPAN,
    classes: options.classes ?? [],
    id: options.id ?? null,
    attributes: options.attrs ?? [],
    children: options.children ?? [],
    span: SPAN,
  };
}

export function call(
  name: string,
  attrs: AttributeNode[] = [],
  children: MarkupNode[] = [],
  slots: { name: string; children: MarkupNode[] }[] = [],
): ComponentCall {
  return {
    kind: "ComponentCall",
    name,
    nameSpan: SPAN,
    attributes: attrs,
    children,
    slots: slots.map((slot) => ({ kind: "Slot", name: slot.name, children: slot.children, span: SPAN })),
    span: SPAN,
  };
}

export function prop(name: string, type: string, defaultValue: string | null = null): Prop {
  return {
    kind: "Prop",
    name,
    type: code(type),
    defaultValue: defaultValue === null ? null : code(defaultValue),
    span: SPAN,
  };
}

export function file(body: MarkupNode[], options: Partial<Omit<File, "kind" | "body" | "span">> = {}): File {
  return {
    kind: "File",
    imports: options.imports ?? [],
    props: options.props ?? null,
    route: options.route ?? null,
    server: options.server ?? null,
    client: options.client ?? null,
    style: options.style ?? null,
    body,
    span: SPAN,
  };
}

export function props(...list: Prop[]): File["props"] {
  return { kind: "PropsSection", props: list, events: [], span: SPAN };
}
