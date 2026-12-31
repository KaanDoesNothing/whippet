/**
 * What the markup analysis decided about browser code (decision 0261), for code generation: the functions of the
 * client module, in the order their indexes are written into the markup, and for each element what it carries.
 * Keyed by syntax tree nodes, which code generation receives unchanged.
 */
import type { Animate, Attribute, AttributeNode, Code, Element, EventHandler, MarkupNode, Transition } from "../ast";

/** The browser parts of one element. */
export interface ElementPlan {
  /** Each handler's function index, or `null` for a handler that only calls an action with server values (0170). */
  readonly handlers: Map<EventHandler, number | null>;
  /** Attributes, class toggles and style properties computed in the browser, with their function index. */
  readonly values: Map<AttributeNode, number>;
  /** `show={...}`, with its function index, or `null` when it reads only server values. */
  show: { readonly attribute: Attribute; readonly fn: number | null } | null;
  /** The function that computes the element's text, when its text uses client state. */
  text: number | null;
  /** `modal` on a `dialog`. */
  modal: Attribute | null;
  /**
   * `transition:`, `in:`, `out:` and `animate:flip` (decision 0351): the function index of options that use client
   * values, or `null` when the server writes them as JSON.
   */
  readonly motion: Map<Transition | Animate, number | null>;
  /** Server values read by the element's browser code, by exact path (decision 0270's `data-w-cap`). */
  readonly captures: Set<string>;
  /** The client-rendered block this element holds (decision 0501): the index of its render function. */
  block: number | null;
  /**
   * Client-rendered blocks among other children of this list, table or `select`, each between two comments
   * (decision 0593): the indexes of their render functions.
   */
  readonly ranges: number[];
}

/** The browser code of one component. */
export interface ClientPlan {
  /** The source of each function of the client module, by index. */
  readonly fns: string[];
  readonly elements: Map<Element, ElementPlan>;
  /** Pieces the server evaluates differently from the browser (`pending(...)` is `false` on the server). */
  readonly server: Map<Code, string>;
  /** Some function turns a value into text with the module's `$t` helper. */
  text: boolean;
  /** Some element has a transition or `animate:flip`: the client module brings the animations (decision 0352). */
  animate: boolean;
  /** The component has browser code or `@client`, so it gets a client root and a client module. */
  browser: boolean;
  /** `fetch` lines (decision 0500), in source order. */
  readonly fetches: FetchPlan[];
  /** Server values that fetch URLs and options read, captured on the client root. */
  readonly rootCaptures: Set<string>;
  /** Client-rendered `@if`, `@for` and `@match` blocks (decision 0501), by node. */
  readonly blocks: Map<MarkupNode, BlockPlan>;
}

/** One `fetch` line in the client module: its name and the functions that compute its URL and options. */
export interface FetchPlan {
  readonly name: string;
  readonly url: number;
  readonly options: number | null;
}

/**
 * A block rendered in the browser (decision 0501). `fn` is the index of its render function in the client module;
 * `browser` is the block with every piece rewritten for the client scope, from which code generation writes that
 * function; `server` is the same block as the server first renders it, with the same runtime attributes. `wrapper`
 * is the `div` around it when it is not the only content of an element; `range` is true when it shares a list, a
 * table or a `select` with other children instead, and sits between two comments (decision 0593).
 */
export interface BlockPlan {
  readonly fn: number;
  readonly browser: MarkupNode;
  readonly server: MarkupNode;
  readonly wrapper: Element | null;
  readonly range: boolean;
}

/**
 * An empty plan.
 *
 * @example
 * ```ts
 * const plan = createPlan();
 * ```
 */
export function createPlan(): ClientPlan {
  return {
    fns: [],
    elements: new Map(),
    server: new Map(),
    text: false,
    animate: false,
    browser: false,
    fetches: [],
    rootCaptures: new Set(),
    blocks: new Map(),
  };
}

/**
 * The plan of `element`, created on first use.
 *
 * @example
 * ```ts
 * elementPlan(plan, element).captures.add("user.id");
 * ```
 */
export function elementPlan(plan: ClientPlan, element: Element): ElementPlan {
  let found = plan.elements.get(element);
  if (found === undefined) {
    found = {
      handlers: new Map(),
      values: new Map(),
      show: null,
      text: null,
      modal: null,
      motion: new Map(),
      captures: new Set(),
      block: null,
      ranges: [],
    };
    plan.elements.set(element, found);
  }
  return found;
}

/** Code as an operand, safe against a trailing `//` comment. */
function operand(code: string): string {
  return `(${code}${code.includes("//") ? "\n" : ""})`;
}

/**
 * Adds a function to the client module and returns its index. `kind` decides its shape: a handler receives the
 * scope and `$event` and runs statements; a value returns an expression.
 *
 * @example
 * ```ts
 * addFn(plan, "handler", "$$s.state.open = false", false); // 0
 * ```
 */
export function addFn(plan: ClientPlan, kind: "handler" | "value", code: string, awaits: boolean): number {
  plan.fns.push(
    kind === "handler" ? `${awaits ? "async " : ""}($$s, $event) => {\n${code}\n}` : `($$s) => ${operand(code)}`,
  );
  return plan.fns.length - 1;
}

/**
 * Text from literal strings and browser expressions, as one expression: `"Page " + $t(x)`. Each value becomes text
 * the way the server writes it: `null` and `undefined` are empty.
 *
 * @example
 * ```ts
 * textExpression(plan, ["Hi ", "$$s.state.name"]); // '"Hi " + $t($$s.state.name)'
 * ```
 */
export function textExpression(plan: ClientPlan, parts: readonly (string | { readonly code: string })[]): string {
  plan.text = true;
  const operands = parts
    .filter((part) => part !== "")
    .map((part) => (typeof part === "string" ? JSON.stringify(part) : `$t${operand(part.code)}`));
  return operands.length === 0 ? '""' : operands.join(" + ");
}
