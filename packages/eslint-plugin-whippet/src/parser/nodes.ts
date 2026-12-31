/**
 * The template tree that the parser adds to the ESLint AST. Every node type starts with `Whip`, so it never
 * collides with ESTree, and rules visit it by name, for example `WhipElement(node) { ... }`.
 *
 * Embedded TypeScript appears as ordinary ESTree nodes (`EsNode`) inside these nodes, so core rules see it.
 */
import type { EsNode, Location } from "./es-node";

/** Fields every template node has. `parent` is set by ESLint while it walks the tree. */
interface Base {
  range: [number, number];
  loc: Location;
  parent?: unknown;
}

/**
 * Text or an expression inside a template: element text, `|` lines, text blocks or quoted attributes.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipTemplate: (node) => console.log(node.parts) };
 * ```
 */
export interface WhipTemplate extends Base {
  type: "WhipTemplate";
  /** Literal text (unescaped, as the compiler sees it) and expressions, in source order. */
  parts: (string | EsNode)[];
}

/**
 * `@props`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipProps: (node) => console.log(node.props) };
 * ```
 */
export interface WhipProps extends Base {
  type: "WhipProps";
  props: WhipProp[];
}

/**
 * `name: Type = default` in `@props`. `id` is the declared identifier, without its type.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipProp: (node) => console.log(node.id) };
 * ```
 */
export interface WhipProp extends Base {
  type: "WhipProp";
  id: EsNode;
  typeAnnotation: EsNode;
  defaultValue: EsNode | null;
}

/**
 * `@route`: `params` and `query` are the declared identifiers (their schema is the initializer, in
 * `paramsSchema` and `querySchema`), `null` when the section has no such line; then the loads.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipRoute: (node) => console.log(node.params) };
 * ```
 */
export interface WhipRoute extends Base {
  type: "WhipRoute";
  params: EsNode | null;
  paramsSchema: EsNode | null;
  query: EsNode | null;
  querySchema: EsNode | null;
  loads: WhipLoad[];
}

/**
 * `@server`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipServer: (node) => console.log(node.body) };
 * ```
 */
export interface WhipServer extends Base {
  type: "WhipServer";
  body: (WhipGuard | WhipListen | WhipRefresh | WhipState | WhipLoad | WhipAction)[];
}

/**
 * `@client`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipClient: (node) => console.log(node.body) };
 * ```
 */
export interface WhipClient extends Base {
  type: "WhipClient";
  body: (WhipState | WhipStore | WhipFetch)[];
}

/**
 * `fetch name: Type = url, { options }` in `@client` (decision 0500).
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipFetch: (node) => console.log(node.id) };
 * ```
 */
export interface WhipFetch extends Base {
  type: "WhipFetch";
  id: EsNode;
  /** The type of the data, when the line has one. */
  typeAnnotation: EsNode | null;
  url: EsNode;
  options: EsNode | null;
}

/**
 * `store name` in `@client` (decision 0009): `id` is a reference to the imported store.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipStore: (node) => console.log(node.id) };
 * ```
 */
export interface WhipStore extends Base {
  type: "WhipStore";
  id: EsNode;
}

/**
 * `guard expr`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipGuard: (node) => console.log(node.expression) };
 * ```
 */
export interface WhipGuard extends Base {
  type: "WhipGuard";
  expression: EsNode;
}

/**
 * `refresh every 30s` (decision 0535): a literal interval, no code.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipRefresh: (node) => console.log(node.seconds) };
 * ```
 */
export interface WhipRefresh extends Base {
  type: "WhipRefresh";
  seconds: number;
}

/**
 * `listen topics` (decision 0420).
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipListen: (node) => console.log(node.expression) };
 * ```
 */
export interface WhipListen extends Base {
  type: "WhipListen";
  expression: EsNode;
}

/**
 * `state name: t.Schema() = init` or `state name: Type = init`, in `@server` or `@client`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipState: (node) => console.log(node.section) };
 * ```
 */
export interface WhipState extends Base {
  type: "WhipState";
  section: "server" | "client";
  id: EsNode;
  /** The `t.` schema expression, when the state has one. */
  schema: EsNode | null;
  /** The TypeScript type, when the state has one. */
  typeAnnotation: EsNode | null;
  init: EsNode;
}

/**
 * `load name = expr`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipLoad: (node) => console.log(node.id) };
 * ```
 */
export interface WhipLoad extends Base {
  type: "WhipLoad";
  id: EsNode;
  expression: EsNode;
}

/**
 * `action name(param: t.Schema())` with its statements. `function` is a real `FunctionDeclaration` (its
 * parameters are plain identifiers), so code path rules such as `consistent-return` see a function.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipAction: (node) => console.log(node.name) };
 * ```
 */
export interface WhipAction extends Base {
  type: "WhipAction";
  name: string;
  /** Parameter schemas, in order. The parameter identifiers are in `function.params`. */
  schemas: EsNode[];
  function: EsNode;
}

/**
 * `@style`. Its stylesheet is not linted.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipStyle: (node) => console.log(node.lang) };
 * ```
 */
export interface WhipStyle extends Base {
  type: "WhipStyle";
  lang: "css" | "scss" | "sass" | "less";
  scoped: boolean;
}

/**
 * `tag.class#id(attributes) text` with children. A missing tag name is `div`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipElement: (node) => console.log(node.name) };
 * ```
 */
export interface WhipElement extends Base {
  type: "WhipElement";
  name: string;
  /** Range of the tag name; empty for an implicit `div`. */
  nameRange: [number, number];
  /** End of the `tag.class#id` head, where `(` or text starts. */
  headEnd: number;
  classes: string[];
  /** The `#id` shorthand, or `null`. */
  elementId: string | null;
  /** `{expr}(...)`: the expression that chooses the tag (decision 0673), or `null`. */
  tag: EsNode | null;
  attributes: WhipAttributeNode[];
  children: WhipMarkupNode[];
}

/**
 * `Name(attributes)` with default content and `@slot` blocks.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipComponentCall: (node) => console.log(node.callee) };
 * ```
 */
export interface WhipComponentCall extends Base {
  type: "WhipComponentCall";
  /** The component reference, an `Identifier`, so `no-undef` and `no-unused-vars` see it. */
  callee: EsNode;
  attributes: WhipAttributeNode[];
  children: WhipMarkupNode[];
  slots: WhipSlot[];
}

/**
 * `@slot name` inside a component call.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipSlot: (node) => console.log(node.name) };
 * ```
 */
export interface WhipSlot extends Base {
  type: "WhipSlot";
  name: string;
  children: WhipMarkupNode[];
}

/**
 * Text from an element line, a `|` line or a text block.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipText: (node) => console.log(node.source) };
 * ```
 */
export interface WhipText extends Base {
  type: "WhipText";
  source: "inline" | "pipe" | "block";
  content: WhipTemplate;
}

/**
 * `@markdown` with its indented Markdown; `content` holds the interpolated expressions.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipMarkdown: (node) => console.log(node.content) };
 * ```
 */
export interface WhipMarkdown extends Base {
  type: "WhipMarkdown";
  content: WhipTemplate;
}

/**
 * `@html expr`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipRawHtml: (node) => console.log(node.expression) };
 * ```
 */
export interface WhipRawHtml extends Base {
  type: "WhipRawHtml";
  expression: EsNode;
}

/**
 * `@if` with its `@else if` and `@else` branches.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipIf: (node) => console.log(node.branches) };
 * ```
 */
export interface WhipIf extends Base {
  type: "WhipIf";
  branches: WhipIfBranch[];
}

/**
 * One branch of `@if`; `test` is `null` for `@else`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipIfBranch: (node) => console.log(node.test) };
 * ```
 */
export interface WhipIfBranch extends Base {
  type: "WhipIfBranch";
  test: EsNode | null;
  children: WhipMarkupNode[];
}

/**
 * `@for item, index in items key item.id` with an optional `@empty` branch.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipFor: (node) => console.log(node.item) };
 * ```
 */
export interface WhipFor extends Base {
  type: "WhipFor";
  /** An identifier or destructuring pattern. */
  item: EsNode;
  index: EsNode | null;
  iterable: EsNode;
  key: EsNode | null;
  children: WhipMarkupNode[];
  empty: WhipMarkupNode[] | null;
}

/**
 * `@await value [as name]` with optional `@pending` and `@catch [error]` branches (decision 0740).
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipAwait: (node) => console.log(node.value) };
 * ```
 */
export interface WhipAwait extends Base {
  type: "WhipAwait";
  value: EsNode;
  /** The loaded value's name, declared for the content. */
  name: EsNode | null;
  children: WhipMarkupNode[];
  pending: WhipMarkupNode[] | null;
  /** The `@catch` branch's error name. */
  error: EsNode | null;
  caught: WhipMarkupNode[] | null;
}

/**
 * `@match value` with `@case` and `@default`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipMatch: (node) => console.log(node.subject) };
 * ```
 */
export interface WhipMatch extends Base {
  type: "WhipMatch";
  subject: EsNode;
  cases: WhipMatchCase[];
  defaultCase: WhipMarkupNode[] | null;
}

/**
 * `@case value`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipMatchCase: (node) => console.log(node.test) };
 * ```
 */
export interface WhipMatchCase extends Base {
  type: "WhipMatchCase";
  test: EsNode;
  children: WhipMarkupNode[];
}

/**
 * `@let name = expr`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipLet: (node) => console.log(node.id) };
 * ```
 */
export interface WhipLet extends Base {
  type: "WhipLet";
  id: EsNode;
  init: EsNode;
}

/**
 * `@children`, or `@children expr` for content held in a value (decision 0690).
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipChildren: (node) => console.log(node.expression) };
 * ```
 */
export interface WhipChildren extends Base {
  type: "WhipChildren";
  expression: EsNode | null;
}

/**
 * `@render name`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipRender: (node) => console.log(node.name) };
 * ```
 */
export interface WhipRender extends Base {
  type: "WhipRender";
  name: string;
}

/**
 * `@doctype`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipDoctype: (node) => console.log(node.range) };
 * ```
 */
export interface WhipDoctype extends Base {
  type: "WhipDoctype";
}

/**
 * `@whippetHead`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipHead: (node) => console.log(node.range) };
 * ```
 */
export interface WhipHead extends Base {
  type: "WhipHead";
}

/**
 * `@component Name(params)`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipLocalComponent: (node) => console.log(node.id) };
 * ```
 */
export interface WhipLocalComponent extends Base {
  type: "WhipLocalComponent";
  id: EsNode;
  params: EsNode[];
  children: WhipMarkupNode[];
}

/**
 * `name="text"`, `name={expr}`, `{name}` or bare `name` (`value` is `null`).
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipAttribute: (node) => console.log(node.name) };
 * ```
 */
export interface WhipAttribute extends Base {
  type: "WhipAttribute";
  name: string;
  value: WhipTemplate | EsNode | null;
}

/**
 * `{...expr}`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipSpread: (node) => console.log(node.argument) };
 * ```
 */
export interface WhipSpread extends Base {
  type: "WhipSpread";
  argument: EsNode;
}

/**
 * `.name={expr}`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipClassToggle: (node) => console.log(node.className) };
 * ```
 */
export interface WhipClassToggle extends Base {
  type: "WhipClassToggle";
  className: string;
  expression: EsNode;
}

/**
 * `style:prop={expr}` or `style:prop="text"`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipStyleProperty: (node) => console.log(node.property) };
 * ```
 */
export interface WhipStyleProperty extends Base {
  type: "WhipStyleProperty";
  property: string;
  value: WhipTemplate | EsNode;
}

/**
 * `on:event.modifier={statements}`. `$event` is a parameter of the handler.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipEventHandler: (node) => console.log(node.event) };
 * ```
 */
export interface WhipEventHandler extends Base {
  type: "WhipEventHandler";
  event: string;
  modifiers: string[];
  body: EsNode[];
}

/**
 * `bind:value={target}`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipBinding: (node) => console.log(node.property) };
 * ```
 */
export interface WhipBinding extends Base {
  type: "WhipBinding";
  property: string;
  target: EsNode;
}

/**
 * `transition:fade`, `in:fly={{ y: 16 }}`, `out:css="toast"` or `transition:use={swing}` (decision 0350).
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipTransition: (node) => console.log(node.direction) };
 * ```
 */
export interface WhipTransition extends Base {
  type: "WhipTransition";
  direction: "both" | "in" | "out";
  name: string;
  value: WhipTemplate | EsNode | null;
}

/**
 * `animate:flip` or `animate:flip={{ duration: 200 }}`.
 *
 * @example
 * ```ts
 * const listener: WhipListener = { WhipAnimate: (node) => console.log(node.name) };
 * ```
 */
export interface WhipAnimate extends Base {
  type: "WhipAnimate";
  name: string;
  options: EsNode | null;
}

/**
 * Any attribute-list entry.
 *
 * @example
 * ```ts
 * const names = (element: WhipElement) => element.attributes.map((attribute: WhipAttributeNode) => attribute.type);
 * ```
 */
export type WhipAttributeNode =
  | WhipAttribute
  | WhipSpread
  | WhipClassToggle
  | WhipStyleProperty
  | WhipEventHandler
  | WhipBinding
  | WhipTransition
  | WhipAnimate;

/**
 * Any markup line.
 *
 * @example
 * ```ts
 * const elements = (children: WhipMarkupNode[]) => children.filter((child) => child.type === "WhipElement");
 * ```
 */
export type WhipMarkupNode =
  | WhipElement
  | WhipComponentCall
  | WhipText
  | WhipMarkdown
  | WhipRawHtml
  | WhipIf
  | WhipFor
  | WhipAwait
  | WhipMatch
  | WhipLet
  | WhipChildren
  | WhipRender
  | WhipDoctype
  | WhipHead
  | WhipLocalComponent;

/**
 * Every template node, by its `type`. Rules use this to type their visitors.
 *
 * @example
 * ```ts
 * type ElementNode = WhipNodes["WhipElement"]; // WhipElement
 * ```
 */
export interface WhipNodes {
  WhipTemplate: WhipTemplate;
  WhipProps: WhipProps;
  WhipProp: WhipProp;
  WhipRoute: WhipRoute;
  WhipServer: WhipServer;
  WhipClient: WhipClient;
  WhipGuard: WhipGuard;
  WhipListen: WhipListen;
  WhipRefresh: WhipRefresh;
  WhipState: WhipState;
  WhipFetch: WhipFetch;
  WhipStore: WhipStore;
  WhipLoad: WhipLoad;
  WhipAction: WhipAction;
  WhipStyle: WhipStyle;
  WhipElement: WhipElement;
  WhipComponentCall: WhipComponentCall;
  WhipSlot: WhipSlot;
  WhipText: WhipText;
  WhipMarkdown: WhipMarkdown;
  WhipRawHtml: WhipRawHtml;
  WhipIf: WhipIf;
  WhipIfBranch: WhipIfBranch;
  WhipFor: WhipFor;
  WhipAwait: WhipAwait;
  WhipMatch: WhipMatch;
  WhipMatchCase: WhipMatchCase;
  WhipLet: WhipLet;
  WhipChildren: WhipChildren;
  WhipRender: WhipRender;
  WhipDoctype: WhipDoctype;
  WhipHead: WhipHead;
  WhipLocalComponent: WhipLocalComponent;
  WhipAttribute: WhipAttribute;
  WhipSpread: WhipSpread;
  WhipClassToggle: WhipClassToggle;
  WhipStyleProperty: WhipStyleProperty;
  WhipEventHandler: WhipEventHandler;
  WhipBinding: WhipBinding;
  WhipTransition: WhipTransition;
  WhipAnimate: WhipAnimate;
}

/**
 * Any template node.
 *
 * @example
 * ```ts
 * const isElement = (node: WhipNode): node is WhipElement => node.type === "WhipElement";
 * ```
 */
export type WhipNode = WhipNodes[keyof WhipNodes];

/**
 * The child keys ESLint follows for each template node, merged with the TypeScript visitor keys.
 *
 * @example
 * ```ts
 * WHIP_VISITOR_KEYS.WhipElement; // ["tag", "attributes", "children"]
 * ```
 */
export const WHIP_VISITOR_KEYS: Readonly<Record<keyof WhipNodes, readonly string[]>> = {
  WhipTemplate: ["parts"],
  WhipProps: ["props"],
  WhipProp: ["id", "typeAnnotation", "defaultValue"],
  WhipRoute: ["params", "paramsSchema", "query", "querySchema", "loads"],
  WhipServer: ["body"],
  WhipClient: ["body"],
  WhipGuard: ["expression"],
  WhipListen: ["expression"],
  WhipRefresh: [],
  WhipState: ["id", "schema", "typeAnnotation", "init"],
  WhipFetch: ["id", "typeAnnotation", "url", "options"],
  WhipStore: ["id"],
  WhipLoad: ["id", "expression"],
  WhipAction: ["schemas", "function"],
  WhipStyle: [],
  WhipElement: ["tag", "attributes", "children"],
  WhipComponentCall: ["callee", "attributes", "children", "slots"],
  WhipSlot: ["children"],
  WhipText: ["content"],
  WhipMarkdown: ["content"],
  WhipRawHtml: ["expression"],
  WhipIf: ["branches"],
  WhipIfBranch: ["test", "children"],
  WhipFor: ["item", "index", "iterable", "key", "children", "empty"],
  WhipAwait: ["value", "name", "children", "pending", "error", "caught"],
  WhipMatch: ["subject", "cases", "defaultCase"],
  WhipMatchCase: ["test", "children"],
  WhipLet: ["id", "init"],
  WhipChildren: ["expression"],
  WhipRender: [],
  WhipDoctype: [],
  WhipHead: [],
  WhipLocalComponent: ["id", "params", "children"],
  WhipAttribute: ["value"],
  WhipSpread: ["argument"],
  WhipClassToggle: ["expression"],
  WhipStyleProperty: ["value"],
  WhipEventHandler: ["body"],
  WhipBinding: ["target"],
  WhipTransition: ["value"],
  WhipAnimate: ["options"],
};
