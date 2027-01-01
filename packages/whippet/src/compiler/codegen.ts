/**
 * Code generation: a checked syntax tree in, the source of an ES module out (decision 0003).
 *
 * The module is TypeScript, because embedded expressions are TypeScript and the compiler does not strip
 * types; the loader transpiles it (decision 0020). Output is deterministic: the same tree always gives the
 * same text, so snapshots are stable.
 */
import type {
  AttributeNode,
  Await,
  Code,
  ComponentCall,
  Element,
  File,
  For,
  LocalComponent,
  MarkdownBlock,
  Match,
  MarkupNode,
  PropsSection,
  RouteSchema,
  RouteSection,
  Text,
} from "./ast";
import { componentProps, emitAttributes, propKey } from "./codegen/attributes";
import { VOID_ELEMENTS, tagName } from "./codegen/html";
import type { Span } from "./diagnostics";
import { applyPlan } from "./client/apply";
import type { ClientPlan } from "./client/plan";
import { checkMarkup } from "./live/check-markup";
import { boundPaths } from "./live/bound";
import { liveDefinition } from "./live/codegen";
import { boundValue, withSelected } from "./live/field-value";
import { callElement, hasForwarded, withForwarded } from "./live/call";
import { liveElement, needsRewrite } from "./live/element";
import { fileNames } from "./live/names";
import type { MarkdownBlockParts } from "./markdown/template-block";
import { splitParams, type Param } from "./codegen/scan";
import { propLocal, propPattern } from "./props";
import {
  block,
  createWriter,
  expr,
  flush,
  fresh,
  html,
  js,
  line,
  type TemplatePiece,
  type Writer,
} from "./codegen/writer";

/** Options for {@link generate}. */
export interface GenerateOptions {
  /** Component name, from the file name. */
  readonly name: string;
  /** Stable component id, see `CompileOptions.id`. */
  readonly id: string;
  /** File name used in source comments. */
  readonly filename: string;
  /** Adds a source location comment before each block statement. */
  readonly dev: boolean;
  /** The compiled `@style` section (decision 0150); absent or `null` parts when the file has none. */
  readonly style?: { readonly css: string | null; readonly attribute: string | null };
  /** Rendered `@markdown` blocks (decision 0162): static HTML and the expressions between it. */
  readonly markdown?: ReadonlyMap<MarkdownBlock, MarkdownBlockParts>;
  /** Set by {@link generate} for a file with `@server`: markup gets the runtime attributes of decision 0171. */
  readonly live?: boolean;
  /** The plan of the file's browser code (decision 0261); {@link generate} computes it when it is not given. */
  readonly client?: ClientPlan;
  /** Set by {@link generate} for a live file: the server paths its template binds (decision 0320). */
  readonly bound?: ReadonlySet<string>;
  /** Inside a `select` bound to server state: the code that reads its value, for each `option` (decision 0321). */
  readonly selectValue?: string | null;
  /** The component is a browser root of its own: a client component (decision 0672 counts roots). */
  readonly root?: boolean;
  /** The object of its `children:` line's components, as code (`{ A, B }`), for the file's own render (0690). */
  readonly parts?: string;
}

/**
 * Elements that never get the scope attribute: the document's own elements, which scoped selectors leave alone,
 * and head elements, which are never styled.
 */
const UNSCOPED_ELEMENTS: ReadonlySet<string> = new Set([
  "html",
  "head",
  "body",
  "meta",
  "link",
  "title",
  "script",
  "style",
  "base",
]);

/** Imports whose default export can carry styles: components and stylesheets (decision 0151). */
const STYLE_IMPORT = /\.(?:whip|md|css|scss|sass|less)$/;

function location(w: Writer, options: GenerateOptions, node: { readonly span: Span }): void {
  if (options.dev) line(w, `// ${options.filename}:${node.span.start.line}:${node.span.start.column}`);
}

function emitText(w: Writer, text: Text): void {
  for (const part of text.content.parts) {
    if (typeof part === "string") html(w, part);
    else expr(w, `$w.escape(${js(part)})`);
  }
}

/**
 * A closure rendering `nodes`, for default content and slots passed to a component. The component that renders it
 * passes `$$p`, the number of browser roots around the place it goes (decision 0672); without it, the content is
 * where its author is.
 */
function contentClosure(w: Writer, nodes: readonly MarkupNode[], options: GenerateOptions): string {
  const inner = createWriter(w.indent + 1, w.counter);
  inner.closure = true;
  inner.pieces = w.pieces;
  line(inner, `let $o = "";`);
  emitNodes(inner, nodes, options);
  line(inner, "return $o;");
  // `$$c` is set while a compound component reads its parts from this content (decision 0690).
  const collects = inner.lines.some((text) => text.includes("$w.renderComponent("));
  const params = collects ? "$$p = $$d, $$c?: $w.Collector" : "$$p = $$d";
  return `async (${params}) => {\n${inner.lines.join("\n")}\n${"  ".repeat(w.indent)}}`;
}

function emitComponentCall(w: Writer, source: ComponentCall, options: GenerateOptions): void {
  location(w, options, source);
  // Handlers of a live component that only call actions are rewritten here, as on elements (decision 0671).
  const call =
    options.live === true && hasForwarded(source)
      ? withForwarded(source, liveElement(callElement(source), null, true).attributes.filter(isForwardedProp))
      : source;
  const children = call.children.length === 0 ? "null" : contentClosure(w, call.children, options);
  const slots = call.slots.map((slot) => `${propKey(slot.name)}: ${contentClosure(w, slot.children, options)}`);
  const slotObject = slots.length === 0 ? "{}" : `{ ${slots.join(", ")} }`;
  line(
    w,
    `$o += await $w.renderComponent(${call.name}, ${componentProps(call.attributes)}, ` +
      `{ children: ${children}, slots: ${slotObject}, context: $ctx.context, depth: $$p }, ${JSON.stringify(call.name)}` +
      // A call in passed content may be a part its receiver collects (decision 0690).
      `${w.closure ? ", $$c" : ""});`,
  );
}

function emitFor(w: Writer, node: For, options: GenerateOptions): void {
  location(w, options, node);
  const counted = node.index !== null || node.empty !== null;
  const counter = counted ? fresh(w, "$i") : "";
  // In a live component each item's top elements carry the key, so the runtime can match them when it morphs.
  const key = options.live === true ? node.key : null;
  const children =
    key === null
      ? node.children
      : node.children.map((child) =>
          // A client-rendered block wrote the key already (decision 0501).
          child.kind === "Element" && !child.attributes.some((a) => a.kind === "Attribute" && a.name === "data-w-key")
            ? liveElement(child, key)
            : child,
        );
  const loop = (): void => {
    if (counted) line(w, `let ${counter} = 0;`);
    block(w, `for (const ${node.item.code} of ${js(node.iterable)})`, () => {
      if (node.index !== null) line(w, `const ${node.index} = ${counter}++;`);
      else if (counted) line(w, `${counter}++;`);
      emitNodes(w, children, options);
    });
    if (node.empty !== null) {
      const empty = node.empty;
      block(w, `if (${counter} === 0)`, () => {
        emitNodes(w, empty, options);
      });
    }
  };
  // A block keeps the counter out of the surrounding scope.
  if (counted) block(w, "", loop);
  else loop();
}

/** A branch of an `@await` block as an async closure with `param` (or none) that returns its HTML. */
function branchClosure(w: Writer, param: string, nodes: readonly MarkupNode[], options: GenerateOptions): string {
  const inner = createWriter(w.indent + 1, w.counter);
  inner.closure = w.closure;
  inner.pieces = w.pieces;
  line(inner, `let $o = "";`);
  emitNodes(inner, nodes, options);
  line(inner, "return $o;");
  return `async (${param}) => {\n${inner.lines.join("\n")}\n${"  ".repeat(w.indent)}}`;
}

/**
 * `@await` (decision 0740): the runtime waits for the value, or, on a streamed page, writes the `@pending` branch
 * now and the content later. The content's closure takes the loaded value under the block's name.
 */
function emitAwait(w: Writer, node: Await, options: GenerateOptions): void {
  location(w, options, node);
  const then = branchClosure(w, node.name, node.children, options);
  const pending = node.pending === null ? "null" : branchClosure(w, "", node.pending, options);
  const caught = node.catch === null ? "null" : branchClosure(w, node.catch.error ?? "", node.catch.children, options);
  line(w, `$o += await $w.awaitBlock(${js(node.value)}, ${then}, ${pending}, ${caught});`);
}

function emitMatch(w: Writer, node: Match, options: GenerateOptions): void {
  location(w, options, node);
  block(w, `switch ${js(node.subject)}`, () => {
    for (const matchCase of node.cases) {
      block(w, `case ${js(matchCase.test)}:`, () => {
        emitNodes(w, matchCase.children, options);
        line(w, "break;");
      });
    }
    if (node.defaultCase !== null) {
      const defaultCase = node.defaultCase;
      block(w, "default:", () => {
        emitNodes(w, defaultCase, options);
      });
    }
  });
}

function emitNode(w: Writer, node: MarkupNode, options: GenerateOptions): void {
  switch (node.kind) {
    case "Element": {
      if (node.tag !== undefined) {
        emitDynamicElement(w, node, node.tag, options);
        return;
      }
      const tag = tagName(node.name);
      const lower = tag.toLowerCase();
      html(w, `<${tag}`);
      const attribute = options.style?.attribute ?? null;
      if (attribute !== null && !UNSCOPED_ELEMENTS.has(lower)) html(w, ` ${attribute}`);
      const select = options.selectValue ?? null;
      const element = select !== null && lower === "option" ? withSelected(node, select) : node;
      const rewritten = options.live === true && needsRewrite(element) ? liveElement(element, null) : element;
      emitAttributes(w, w.closure ? withOwner(rewritten) : rewritten);
      html(w, ">");
      if (VOID_ELEMENTS.has(lower)) return;
      // A select or textarea bound to server state renders the state's value (decision 0321).
      const value = options.bound === undefined ? null : boundValue(node, options.bound);
      if (value !== null && lower === "textarea" && node.children.length === 0) {
        expr(w, `$w.escape(${value})`);
      } else emitNodes(w, node.children, lower === "select" ? { ...options, selectValue: value } : options);
      html(w, `</${tag}>`);
      return;
    }
    case "Text":
      emitText(w, node);
      return;
    case "Markdown":
      for (const part of options.markdown?.get(node) ?? []) {
        if (typeof part === "string") html(w, part);
        else expr(w, `$w.escape(${js(part)})`);
      }
      return;
    case "RawHtml":
      expr(w, `$w.raw(${js(node.expression)})`);
      return;
    case "ComponentCall":
      emitComponentCall(w, node, options);
      return;
    case "If":
      location(w, options, node);
      node.branches.forEach((branch, index) => {
        const test = branch.test === null ? "" : ` ${js(branch.test)}`;
        line(w, `${index === 0 ? "if" : branch.test === null ? "} else" : "} else if"}${test} {`);
        w.indent += 1;
        emitNodes(w, branch.children, options);
        flush(w);
        w.indent -= 1;
      });
      line(w, "}");
      return;
    case "Await":
      emitAwait(w, node, options);
      return;
    case "For":
      emitFor(w, node, options);
      return;
    case "Match":
      emitMatch(w, node, options);
      return;
    case "Let":
      location(w, options, node);
      line(w, `const ${node.name} = ${js(node.value)};`);
      return;
    case "Children":
      // Content held in a value, or, in a compound component, the content that is not a part (decision 0690).
      if (node.expression !== undefined) line(w, `$o += await $w.content(${js(node.expression)}, $$p);`);
      else if (options.parts !== undefined) line(w, `$o += await $w.rest($ctx, ${options.parts}, $$p);`);
      else line(w, "$o += await $w.children($ctx, $$p);");
      return;
    case "Render":
      line(w, `$o += await $w.slot($ctx, ${JSON.stringify(node.name)}, $$p);`);
      return;
    case "Doctype":
      html(w, "<!DOCTYPE html>");
      return;
    case "WhippetHead":
      // The page's stylesheets go here once the whole page has rendered (decision 0152).
      expr(w, "$w.head()");
      return;
    case "LocalComponent":
      // Local components are hoisted to module scope.
      return;
  }
}

/**
 * `{expr}(attrs)` (decision 0673): the tag is checked when the server renders (`$w.tag` refuses names that are not
 * elements, and elements whose content is not text), and a void tag gets no content or closing tag. A client block
 * has the checks from their own piece, `$wt` (decision 0682).
 */
function emitDynamicElement(w: Writer, node: Element, tag: Code, options: GenerateOptions): void {
  const name = fresh(w, "$t");
  w.pieces?.add("tag");
  const helpers = w.pieces === null ? "$w" : "$wt";
  line(w, `const ${name} = ${helpers}.tag(${js(tag)});`);
  html(w, "<");
  expr(w, name);
  const attribute = options.style?.attribute ?? null;
  if (attribute !== null) html(w, ` ${attribute}`);
  const rewritten = options.live === true && needsRewrite(node) ? liveElement(node, null) : node;
  emitAttributes(w, w.closure ? withOwner(rewritten) : rewritten);
  html(w, ">");
  block(w, `if (!${helpers}.isVoid(${name}))`, () => {
    emitNodes(w, node.children, options);
    html(w, "</");
    expr(w, name);
    html(w, ">");
  });
}

/**
 * An element of content passed to a component, with browser parts: `data-w-up` says how many browser roots lie
 * between it and the component whose code it runs, the author of the content (decision 0672).
 */
function withOwner(element: Element): Element {
  const runtime = element.attributes.some((a) => a.kind === "Attribute" && a.name.startsWith("data-w-"));
  if (!runtime) return element;
  const span = element.span;
  const value: Code = { kind: "Code", code: "$w.up($$p - $$d)", span, lineStarts: [span.start.offset] };
  return { ...element, attributes: [...element.attributes, { kind: "Attribute", name: "data-w-up", value, span }] };
}

/** The attributes of a call's rewritten stand-in that become props: not the stand-in's own `div` parts. */
function isForwardedProp(attribute: AttributeNode): boolean {
  return attribute.kind === "Attribute";
}

/** Siblings: adjacent text joins with one space, and nothing else adds whitespace. */
function emitNodes(w: Writer, nodes: readonly MarkupNode[], options: GenerateOptions): void {
  let previous: MarkupNode | null = null;
  for (const node of nodes) {
    if (node.kind === "Text" && previous?.kind === "Text") html(w, " ");
    emitNode(w, node, options);
    previous = node;
  }
}

/**
 * Embedded code followed by a line break when it may end in a `//` comment, which would otherwise swallow the
 * `;` or `)` generated after it. A `//` inside a string only adds a harmless line break.
 */
const endable = (code: string): string =>
  code.includes("//")
    ? `${code}
`
    : code;

/**
 * The props type and the destructuring that applies defaults; `pattern` is the destructuring without its
 * right-hand side, for the parts of a live component, which read props from the env.
 */
function propsCode(params: readonly Param[]): { type: string; destructure: string | null; pattern: string | null } {
  if (params.length === 0) return { type: "Record<string, never>", destructure: null, pattern: null };
  // A rest prop (decision 0652) lets the type take any other attribute; `class` is read as `className` (0651).
  const fields = params.map((param) => {
    if (param.rest === true) return "readonly [attribute: string]: unknown";
    const optional = param.optional || param.defaultValue !== null ? "?" : "";
    return `readonly ${propKey(param.name)}${optional}: ${endable(param.type ?? "unknown")}`;
  });
  // A rest element must come last in a destructuring, wherever its line is.
  const ordered = [...params.filter((param) => param.rest !== true), ...params.filter((param) => param.rest === true)];
  const names = ordered.map((param) =>
    param.defaultValue === null ? propPattern(param) : `${propPattern(param)} = (${endable(param.defaultValue)})`,
  );
  const pattern = `const { ${names.join(", ")} }`;
  return { type: `{ ${fields.join("; ")} }`, destructure: `${pattern} = $props;`, pattern };
}

/**
 * `resolve`, for a parent that collects this component as a part (decision 0690): the declared props with their
 * defaults, and every other attribute. Defaults may read earlier props, so it destructures as `render` does.
 */
function resolveMethod(params: readonly Param[]): string[] {
  const declared = params.filter((param) => param.rest !== true);
  if (declared.length === 0) return [];
  const names = declared.map((param) =>
    param.defaultValue === null ? propPattern(param) : `${propPattern(param)} = (${endable(param.defaultValue)})`,
  );
  const fields = declared.map((param) => {
    const local = propLocal(param.name);
    return local === param.name ? param.name : `${propKey(param.name)}: ${local}`;
  });
  return [
    "  resolve($props: $Props) {",
    `    const { ${names.join(", ")}, ...$$rest } = $props;`,
    `    return { props: { ${fields.join(", ")} }, attrs: $$rest };`,
    "  },",
  ];
}

function fileParams(props: PropsSection | null): Param[] {
  return (props?.props ?? []).map((prop) => ({
    name: prop.name,
    optional: false,
    type: prop.type.code,
    defaultValue: prop.defaultValue?.code ?? null,
    offset: 0,
    ...(prop.rest === true ? { rest: true as const } : {}),
  }));
}

/** Every name a `@route` section brings into the template: `params`, `query`, then each load. */
function routeNames(route: RouteSection): string[] {
  return ["params", "query", ...route.loads.map((load) => load.name)];
}

/**
 * The `route` export (decision 0110): the schemas, built with the router's `t`, and an async `load` that runs
 * each load in order with the built-ins in scope. Named `$route` inside the module so an import called `route`
 * cannot clash with it.
 */
function routeExport(route: RouteSection): string[] {
  const schema = (node: RouteSchema | null): string => (node === null ? "null" : `(${endable(node.schema.code)})`);
  return [
    "const $route = $w.route({",
    `  schemas: (t) => ({ params: ${schema(route.params)}, query: ${schema(route.query)} }),`,
    "  async load({ params, query, ctx, t, redirect, notFound, defer }) {",
    ...route.loads.map((load) => `    const ${load.name} = await (${endable(load.expression.code)});`),
    `    return { ${routeNames(route).join(", ")} };`,
    "  },",
    "});",
    "export { $route as route };",
    "",
  ];
}

/** The `render` method of a component, indented for its place in the module. */
function renderMethod(
  params: readonly Param[],
  typeName: string,
  body: readonly MarkupNode[],
  options: GenerateOptions,
  counter: { next: number },
  route: RouteSection | null = null,
  client: readonly string[] = [],
): string[] {
  const w = createWriter(2, counter);
  const { destructure } = propsCode(params);
  if (destructure !== null) line(w, destructure);
  // Browser roots around this render, its own included, and around the current place (decision 0672).
  const depthAt = w.lines.length;
  line(w, `const $$d = ($ctx.depth ?? 0) + ${options.root === true ? "1" : "0"};`);
  line(w, "const $$p = $$d;");
  // A compound component reads its parts before anything else, so client state may start from them (0690).
  if (options.parts !== undefined) line(w, `const children = await $w.parts($ctx, ${options.parts}, $$p);`);
  if (route !== null) {
    line(
      w,
      `const { ${routeNames(route).join(", ")} } = ` + `$w.routeData($ctx, $route, ${JSON.stringify(options.id)});`,
    );
  }
  for (const statement of client) line(w, statement);
  line(w, `let $o = "";`);
  emitNodes(w, body, options);
  line(w, "return $o;");
  flush(w);
  // A render that passes no content, calls no component and places no browser code never reads the depth: a static
  // component pays nothing for it (decision 0683). `$$` names are reserved for generated code.
  if (!w.lines.slice(depthAt + 2).some((text) => /\$\$[dp]\b/.test(text))) w.lines.splice(depthAt, 2);
  return [`  async render($props: ${typeName}, $ctx: $w.RenderContext): Promise<string> {`, ...w.lines, "  },"];
}

function collectLocal(nodes: readonly MarkupNode[], found: LocalComponent[]): void {
  for (const node of nodes) {
    if (node.kind === "LocalComponent") found.push(node);
    if (node.kind === "Element" || node.kind === "ComponentCall" || node.kind === "LocalComponent") {
      collectLocal(node.children, found);
    }
  }
}

function localComponent(node: LocalComponent, options: GenerateOptions, counter: { next: number }): string[] {
  const result = splitParams(node.params.code);
  // Analysis already rejected invalid parameter lists, so this branch only guards against misuse.
  const params = "params" in result ? result.params : [];
  const { type } = propsCode(params);
  return [
    `const ${node.name} = $w.component<${type}>({`,
    `  name: ${JSON.stringify(node.name)},`,
    `  id: ${JSON.stringify(`${options.id}#${node.name}`)},`,
    ...renderMethod(params, type, node.children, options, counter),
    "});",
    "",
  ];
}

/**
 * Generates the module source for a checked file.
 *
 * @example
 * ```ts
 * const code = generate(file, { name: "Login", id: "views/Login", filename: "Login.whip", dev: false });
 * ```
 */
export function generate(source: File, options: GenerateOptions): string {
  const counter = { next: 0 };
  // Browser code becomes runtime attributes first (decision 0261); a file without any keeps its tree.
  const plan = options.client ?? planClient(source);
  const file = plan.browser || plan.elements.size > 0 ? applyPlan(source, plan, options.id) : source;
  const client = [...clientStates(file), ...fetchStatements(file, options.id)];
  const params = fileParams(file.props);
  const { type } = propsCode(params);
  const imports = file.imports.map((node) => {
    const statement = node.statement.code.trim();
    return statement.endsWith(";") ? statement : `${statement};`;
  });
  const locals: LocalComponent[] = [];
  collectLocal(file.body, locals);
  const uses = file.imports.filter((node) => !node.typeOnly && STYLE_IMPORT.test(node.source));
  const css = options.style?.css ?? null;
  const used = uses.map((_, i) => `$u${String(i)}.default`).join(", ");
  const styles =
    css === null && uses.length === 0 ? [] : [`  styles: { css: ${JSON.stringify(css)}, uses: () => [${used}] },`];

  const live = file.server !== null;
  const scoped: GenerateOptions = live
    ? { ...options, live, bound: new Set(boundPaths(source)) }
    : { ...options, live };
  // Local components render where they are called; only the file's own render is a root and has parts.
  const partNames = file.props?.parts?.components.map((part) => part.name) ?? [];
  const partMap = partNames.length === 0 ? null : `{ ${partNames.join(", ")} }`;
  const own: GenerateOptions =
    partMap === null ? { ...scoped, root: plan.browser } : { ...scoped, root: plan.browser, parts: partMap };

  const out = [
    `// Generated by Whippet from ${options.filename}. Do not edit.`,
    `import * as $w from "whippet-lang/runtime";`,
    // Live components build their schemas with Elysia's `t`; only they import Elysia (decision 0171).
    ...(live ? [`import { t as $t } from "elysia";`] : []),
    ...imports,
    ...uses.map((node, i) => `import * as $u${String(i)} from ${JSON.stringify(node.source)};`),
    "",
    `type $Props = ${type};`,
    "",
    ...locals.flatMap((node) => localComponent(node, scoped, counter)),
    ...(file.route === null ? [] : routeExport(file.route)),
    ...(live ? liveModule(file, params, scoped, counter, client) : []),
    "export default $w.component<$Props>({",
    `  name: ${JSON.stringify(options.name)},`,
    `  id: ${JSON.stringify(options.id)},`,
    ...styles,
    ...(partMap === null ? [] : [`  parts: () => (${partMap}),`]),
    ...resolveMethod(params),
    ...(live ? LIVE_RENDER : renderMethod(params, "$Props", file.body, own, counter, file.route, client)),
    "});",
    "",
  ];
  return out.join("\n");
}

/** A live component renders through `live.render` (decision 0180); the plain `render` is never called. */
const LIVE_RENDER = [
  "  live: $live,",
  "  async render(): Promise<string> {",
  `    throw new Error("A live component renders through its live definition.");`,
  "  },",
];

function liveModule(
  file: File,
  params: readonly Param[],
  options: GenerateOptions,
  counter: { next: number },
  client: readonly string[],
) {
  return liveDefinition({
    file,
    names: fileNames(file),
    // From the file as written: the browser plan turned some bindings into attributes (decision 0887).
    bound: [...(options.bound ?? [])].sort(),
    props: propsCode(params).pattern,
    client,
    markup: (w) => {
      emitNodes(w, file.body, options);
    },
    counter,
  });
}

/**
 * The plan of a file's browser code, from the same markup analysis that reported its problems.
 *
 * @example
 * ```ts
 * planClient(file).fns; // the functions of the client module
 * ```
 */
export function planClient(file: File): ClientPlan {
  // The file was analyzed without errors before generation, so the problems found again here are none.
  return checkMarkup({ source: "", names: fileNames(file), diagnostics: [] }, file);
}

/**
 * Each `fetch` line as the server runs it for the first render (decision 0503): the URL and options as written,
 * evaluated after the client state they may read. The result object is what the markup reads.
 */
function fetchStatements(file: File, id: string): string[] {
  return (file.client?.fetches ?? []).map((line) => {
    const type = line.type === null ? "unknown" : endable(line.type.code);
    const options = line.options === null ? "" : `, options: () => ${js(line.options)}`;
    return (
      `const ${line.name} = await $w.fetchData<${type}>({ id: ${JSON.stringify(id)}, name: ${JSON.stringify(line.name)}, ` +
      `url: () => ${js(line.url)}${options} });`
    );
  });
}

/**
 * The render function of a client-rendered block (decision 0501), for the client module: the block's browser copy
 * written with the server's own code generation, so escaping and the value rules are the same. `$w` is the
 * browser-safe part of the runtime (`whippet:template`), and `styleAttribute` the component's scope attribute.
 * `pieces` collects the pieces of the block helpers the function needs besides (decision 0682).
 *
 * @example
 * ```ts
 * browserTemplate(block.browser, null); // '($$s) => { let $o = ""; ... return $o; }'
 * ```
 */
export function browserTemplate(
  node: MarkupNode,
  styleAttribute: string | null,
  pieces = new Set<TemplatePiece>(),
): string {
  const w = createWriter(3);
  w.pieces = pieces;
  line(w, `let $o = "";`);
  // The block renders inside its own root: nothing in it belongs further out (decision 0672).
  line(w, "const $$d = 0, $$p = 0;");
  const options: GenerateOptions = {
    name: "",
    id: "",
    filename: "",
    dev: false,
    live: false,
    ...(styleAttribute === null ? {} : { style: { css: null, attribute: styleAttribute } }),
  };
  emitNodes(w, [node], options);
  line(w, "return $o;");
  flush(w);
  return `($$s) => {\n${w.lines.join("\n")}\n    }`;
}

/**
 * Client state as the server computes it for the first render: its initial expression runs once per render, and
 * its value is what `show`, attributes and text show until the browser takes over (decision 0261).
 */
function clientStates(file: File): string[] {
  return (file.client?.states ?? []).map((state) => {
    // A written type keeps `state n: number | null = null` from being typed as `null` in the module.
    const type = state.type === null ? "" : `: ${endable(state.type.code)}`;
    return `const ${state.name}${type} = ${js(state.init)};`;
  });
}
