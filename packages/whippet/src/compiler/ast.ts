/**
 * The syntax tree of one `.whip` file. This is the contract between the parser, code generation and,
 * later, the ESLint parser, so it stays plain data: no classes, no parent pointers, no methods.
 *
 * Every node has a `span` pointing at the exact source range. Embedded TypeScript is kept as source
 * text plus the span where it starts, so later stages can parse it again with correct positions.
 */
import type { Span } from "./diagnostics";

/**
 * Embedded TypeScript (an expression, a type, a parameter list or statements) exactly as written.
 *
 * For code spanning several lines, `code` has the common indentation removed and `lineStarts` holds the
 * source offset where each line of `code` begins, so a position inside `code` maps back to the file.
 */
export interface Code {
  readonly kind: "Code";
  readonly code: string;
  readonly span: Span;
  readonly lineStarts: readonly number[];
}

/** Text with `{expr}` interpolations, from element text, `|` lines, text blocks or quoted attributes. */
export interface Template {
  readonly kind: "Template";
  /** Literal strings are already unescaped (`\{` became `{`) but not HTML-escaped. */
  readonly parts: readonly (string | Code)[];
  readonly span: Span;
}

// ---------------------------------------------------------------------------------------------------
// File and sections
// ---------------------------------------------------------------------------------------------------

export interface File {
  readonly kind: "File";
  readonly imports: readonly Import[];
  readonly props: PropsSection | null;
  /** `@route`: what a request passes to a page (decision 0004). Only allowed in files under `pages/`. */
  readonly route: RouteSection | null;
  readonly server: ServerSection | null;
  readonly client: ClientSection | null;
  readonly style: StyleSection | null;
  readonly body: readonly MarkupNode[];
  readonly span: Span;
}

/**
 * `@style [css|scss|sass|less] [global]` followed by an indented stylesheet (decision 0005).
 * Scoped by default; `global` opts out.
 * Parsed from milestone 1 so the section order is fixed; compiling it arrives with milestone 4.
 */
export interface StyleSection {
  readonly kind: "StyleSection";
  readonly lang: "css" | "scss" | "sass" | "less";
  readonly scoped: boolean;
  /** The stylesheet with its indentation removed. `{` is literal here: styles never interpolate. */
  readonly source: Code;
  readonly span: Span;
}

/** `@import ...`: an ES import statement; `code` is the statement without the leading `@`. */
export interface Import {
  readonly kind: "Import";
  readonly statement: Code;
  /** The module specifier, for example `"../db"` or `"./components/StatTile.whip"`. */
  readonly source: string;
  readonly typeOnly: boolean;
  readonly span: Span;
}

export interface PropsSection {
  readonly kind: "PropsSection";
  readonly props: readonly Prop[];
  /** `on:name: Type` lines: the events the component sends (decision 0671). */
  readonly events: readonly EventDeclaration[];
  /** The `children: A | B` line: the components the content is made of (decision 0690). */
  readonly parts?: PartsDeclaration;
  readonly span: Span;
}

/**
 * `children: A | B` inside `@props` (decision 0690): the content is made of calls of these components, which the
 * component receives as `children`, a list of parts, instead of rendering the content as written.
 */
export interface PartsDeclaration {
  readonly kind: "Parts";
  /** Each listed component, by its import name, in source order. */
  readonly components: readonly { readonly name: string; readonly span: Span }[];
  readonly span: Span;
}

/**
 * `on:name: Type` inside `@props`: the component sends the event `name` with `detail` of type `Type` (decision
 * 0671), so a call can write `on:name={...}`, with `$event.detail` typed, or `bind:prop` for `on:propchange`.
 */
export interface EventDeclaration {
  readonly kind: "Event";
  readonly name: string;
  readonly nameSpan: Span;
  /** The type of `$event.detail`. */
  readonly type: Code;
  readonly span: Span;
}

/**
 * `name: Type` or `name: Type = default` inside `@props`, or `...name`, which collects every attribute of a call
 * that is not a declared prop (decision 0652). A prop named `class` is read as `className` (decision 0651).
 */
export interface Prop {
  readonly kind: "Prop";
  readonly name: string;
  /** `Readonly<Record<string, unknown>>` for the rest line, which has no type of its own. */
  readonly type: Code;
  readonly defaultValue: Code | null;
  readonly span: Span;
  /** Set on the `...name` line only. */
  readonly rest?: true;
}

/**
 * `@route` in a page or layout under `pages/`: the `params` and `query` schemas, then per-request loads.
 * It runs once per request on the server, before rendering (decisions 0004 and 0110).
 */
export interface RouteSection {
  readonly kind: "RouteSection";
  /** `params: t.Object({ ... })`, validated against the path's parameters. */
  readonly params: RouteSchema | null;
  /** `query: t.Object({ ... })`, validated against the query string. */
  readonly query: RouteSchema | null;
  /** `load name = expr`, run in source order after validation; each sees the ones before it. */
  readonly loads: readonly Load[];
  readonly span: Span;
}

/** `params: schema` or `query: schema` inside `@route`. */
export interface RouteSchema {
  readonly kind: "RouteSchema";
  readonly name: "params" | "query";
  /** The `t.` schema expression. */
  readonly schema: Code;
  readonly span: Span;
}

export interface ServerSection {
  readonly kind: "ServerSection";
  readonly declarations: readonly ServerDeclaration[];
  readonly span: Span;
}

export type ServerDeclaration = Guard | Listen | Refresh | State | Load | Action;

export interface Guard {
  readonly kind: "Guard";
  readonly expression: Code;
  readonly span: Span;
}

/** `listen topics` in `@server` (decision 0420): a topic or a list of topics the component refreshes on. */
export interface Listen {
  readonly kind: "Listen";
  readonly expression: Code;
  readonly span: Span;
}

/**
 * `refresh every 30s` in `@server` (decision 0535): the browser refreshes the component on this interval, through
 * the same path as a push. `seconds` is a whole number from 1 to 86 400.
 */
export interface Refresh {
  readonly kind: "Refresh";
  readonly seconds: number;
  readonly span: Span;
}

/**
 * `state name: Type = init` in `@server` or `@client`.
 * `schema` is set when the annotation is a `t.` schema expression; `type` when it is a TypeScript type.
 * At most one of them is set; neither means the type is inferred from `init`.
 */
export interface State {
  readonly kind: "State";
  readonly name: string;
  readonly schema: Code | null;
  readonly type: Code | null;
  readonly init: Code;
  readonly span: Span;
}

export interface Load {
  readonly kind: "Load";
  readonly name: string;
  readonly expression: Code;
  readonly span: Span;
}

export interface Action {
  readonly kind: "Action";
  readonly name: string;
  readonly params: readonly ActionParam[];
  /** The indented statements; `null` for an empty action such as `action refresh()`. */
  readonly body: Code | null;
  readonly span: Span;
}

export interface ActionParam {
  readonly kind: "ActionParam";
  readonly name: string;
  /** The `t.` schema. Validation that it is one belongs to analysis, not parsing. */
  readonly schema: Code;
  readonly span: Span;
}

export interface ClientSection {
  readonly kind: "ClientSection";
  readonly states: readonly State[];
  /** `store name` lines (decision 0009), in source order. */
  readonly stores: readonly StoreLine[];
  /** `fetch name = url` lines (decisions 0014 and 0500), in source order. */
  readonly fetches: readonly Fetch[];
  readonly span: Span;
}

/**
 * `fetch name = url`, `fetch name: Type = url` or `fetch name = url, { options }` in `@client` (decision 0500).
 * `type` is the type of the JSON data; `options` is the object literal after the URL, which analysis checks.
 */
export interface Fetch {
  readonly kind: "Fetch";
  readonly name: string;
  readonly nameSpan: Span;
  readonly type: Code | null;
  readonly url: Code;
  readonly options: Code | null;
  readonly span: Span;
}

/**
 * `store name` in `@client`: declares that the imported binding `name` is a shared store, so browser code may read
 * it and handlers may change its fields (decision 0009). `whippet check` proves that the import is a `store(...)`.
 */
export interface StoreLine {
  readonly kind: "Store";
  readonly name: string;
  readonly nameSpan: Span;
  readonly span: Span;
}

// ---------------------------------------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------------------------------------

export type MarkupNode =
  | Element
  | ComponentCall
  | Text
  | RawHtml
  | If
  | For
  | Await
  | Match
  | Let
  | Children
  | Render
  | Doctype
  | WhippetHead
  | LocalComponent
  | MarkdownBlock;

/** `tag.class#id(attrs) text` with children. A missing tag name means `div`. */
export interface Element {
  readonly kind: "Element";
  readonly name: string;
  readonly nameSpan: Span;
  /** Classes and id from the `.class#id` shorthand, in source order. */
  readonly classes: readonly string[];
  readonly id: string | null;
  readonly attributes: readonly AttributeNode[];
  readonly children: readonly MarkupNode[];
  readonly span: Span;
  /**
   * `{expr}(attrs)`: the tag is the value of `expr`, chosen when the server renders (decision 0673). `name` is then
   * `div`, which the checks that look at the tag name treat as any element.
   */
  readonly tag?: Code;
}

/** `Name(attrs)` with optional default content and `@slot` blocks. */
export interface ComponentCall {
  readonly kind: "ComponentCall";
  readonly name: string;
  readonly nameSpan: Span;
  readonly attributes: readonly AttributeNode[];
  /** Default content, rendered by `@children`. */
  readonly children: readonly MarkupNode[];
  readonly slots: readonly Slot[];
  readonly span: Span;
}

export interface Slot {
  readonly kind: "Slot";
  readonly name: string;
  readonly children: readonly MarkupNode[];
  readonly span: Span;
}

/**
 * Text content. `source` records where it came from, because whitespace joining differs:
 * adjacent `pipe` and `block` lines are joined by one space; `inline` follows its element name.
 */
export interface Text {
  readonly kind: "Text";
  readonly source: "inline" | "pipe" | "block";
  readonly content: Template;
  readonly span: Span;
}

/**
 * `@markdown` followed by indented Markdown (decisions 0004 and 0162). Parsed like a `tag.` text block: `{expr}`
 * interpolates, `\{` is a literal brace. The Markdown is rendered at compile time; expressions are escaped and
 * substituted at render time.
 */
export interface MarkdownBlock {
  readonly kind: "Markdown";
  /**
   * The block's lines with its indentation removed, joined by `"\n"` strings. Blank lines inside the block are
   * kept, because they separate Markdown paragraphs.
   */
  readonly content: Template;
  readonly span: Span;
}

/** `@html expr`: written without escaping. */
export interface RawHtml {
  readonly kind: "RawHtml";
  readonly expression: Code;
  readonly span: Span;
}

export interface If {
  readonly kind: "If";
  /** `@if` then each `@else if`; the final `@else` has `test: null`. */
  readonly branches: readonly IfBranch[];
  readonly span: Span;
}

export interface IfBranch {
  readonly test: Code | null;
  readonly children: readonly MarkupNode[];
  readonly span: Span;
}

/** `@for item, index in items key item.id` with an optional `@empty` branch. */
export interface For {
  readonly kind: "For";
  /** A binding name or destructuring pattern, as written. */
  readonly item: Code;
  readonly index: string | null;
  readonly iterable: Code;
  readonly key: Code | null;
  readonly children: readonly MarkupNode[];
  readonly empty: readonly MarkupNode[] | null;
  readonly span: Span;
}

/**
 * `@await value` or `@await value as name`, with optional `@pending` and `@catch error` branches (decision 0740):
 * shows a deferred load. The children see the loaded value under `name`; `@pending` shows while it loads on a
 * streamed page; `@catch` shows when it fails.
 */
export interface Await {
  readonly kind: "Await";
  readonly value: Code;
  /** The name of the loaded value: after `as`, else the value itself, which is then a plain name. */
  readonly name: string;
  readonly nameSpan: Span;
  readonly children: readonly MarkupNode[];
  readonly pending: readonly MarkupNode[] | null;
  /** The `@catch` branch; `error` is the name it gives the failure, `null` when it gives none. */
  readonly catch: { readonly error: string | null; readonly children: readonly MarkupNode[] } | null;
  readonly span: Span;
}

export interface Match {
  readonly kind: "Match";
  readonly subject: Code;
  readonly cases: readonly MatchCase[];
  readonly defaultCase: readonly MarkupNode[] | null;
  readonly span: Span;
}

export interface MatchCase {
  readonly test: Code;
  readonly children: readonly MarkupNode[];
  readonly span: Span;
}

/** `@let name = expr`; the value may continue over several lines until its brackets close. */
export interface Let {
  readonly kind: "Let";
  readonly name: string;
  readonly value: Code;
  readonly span: Span;
}

/** `@children`, or `@children expr` for content held in a value, such as a part's (decision 0690). */
export interface Children {
  readonly kind: "Children";
  readonly expression?: Code;
  readonly span: Span;
}

export interface Render {
  readonly kind: "Render";
  readonly name: string;
  readonly span: Span;
}

export interface Doctype {
  readonly kind: "Doctype";
  readonly span: Span;
}

export interface WhippetHead {
  readonly kind: "WhippetHead";
  readonly span: Span;
}

/** `@component Name(props)`: a stateless component local to the file. */
export interface LocalComponent {
  readonly kind: "LocalComponent";
  readonly name: string;
  /** The parameter list between the parentheses, as written, for example `label: string, href?: string`. */
  readonly params: Code;
  readonly children: readonly MarkupNode[];
  readonly span: Span;
}

// ---------------------------------------------------------------------------------------------------
// Attributes
// ---------------------------------------------------------------------------------------------------

export type AttributeNode =
  Attribute | Spread | ClassToggle | StyleProperty | EventHandler | Binding | Transition | Animate;

/**
 * `name="text"`, `name="Hi {x}"`, `name={expr}`, `{name}` shorthand or bare `name`.
 * `show` and `modal` are ordinary attributes at parse time; analysis gives them meaning.
 */
export interface Attribute {
  readonly kind: "Attribute";
  readonly name: string;
  /** `null` for a bare attribute such as `required`, which means `true`. */
  readonly value: Template | Code | null;
  readonly span: Span;
}

/** `{...expr}` */
export interface Spread {
  readonly kind: "Spread";
  readonly expression: Code;
  readonly span: Span;
}

/** `.name={expr}` */
export interface ClassToggle {
  readonly kind: "ClassToggle";
  readonly className: string;
  readonly expression: Code;
  readonly span: Span;
}

/** `style:prop={expr}` or `style:prop="text {x}"` */
export interface StyleProperty {
  readonly kind: "StyleProperty";
  readonly property: string;
  readonly value: Template | Code;
  readonly span: Span;
}

/** `on:event.mod.mod={statements}`; `debounce.300ms` keeps its argument as one modifier `debounce.300ms`. */
export interface EventHandler {
  readonly kind: "EventHandler";
  readonly event: string;
  readonly modifiers: readonly string[];
  readonly handler: Code;
  readonly span: Span;
}

/** `bind:value={target}` or `bind:checked={target}` */
export interface Binding {
  readonly kind: "Binding";
  readonly property: string;
  readonly target: Code;
  readonly span: Span;
}

/**
 * `transition:fade`, `in:fly={{ y: 16 }}`, `out:fade`, `transition:css="toast"` or `transition:use={wiggle}`
 * (decisions 0012 and 0350): how an element enters and leaves. Analysis checks the name and the value.
 */
export interface Transition {
  readonly kind: "Transition";
  /** `transition:` animates both ways; `in:` only entering, `out:` only leaving. */
  readonly direction: "both" | "in" | "out";
  /** A built-in (`fade`, `slide`, `scale`, `fly`, `blur`), `css` or `use`, as written. */
  readonly name: string;
  readonly nameSpan: Span;
  /** The options in braces, the class prefix in quotes for `css`, or `null` when bare. */
  readonly value: Template | Code | null;
  readonly span: Span;
}

/** `animate:flip` or `animate:flip={{ duration: 200 }}` on an item of a keyed `@for` (decision 0350). */
export interface Animate {
  readonly kind: "Animate";
  /** `flip`, the only animation, as written. */
  readonly name: string;
  readonly nameSpan: Span;
  /** The options in braces, or `null` when bare. */
  readonly options: Code | null;
  readonly span: Span;
}
