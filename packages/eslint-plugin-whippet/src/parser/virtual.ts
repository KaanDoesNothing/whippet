/**
 * Turns a parsed `.whip` file into a virtual TypeScript module for ESLint, plus a builder that later turns
 * the parsed module back into the template tree.
 *
 * Each embedded expression is written in the scope it has in the compiled component: props, state, loads and
 * actions at module level, `@let` as a `const`, `@for` as a `for...of`, `@if` as an `if`, `@match` as a
 * `switch`, handlers as arrow functions with a `$event` parameter. Core scope rules (`no-undef`,
 * `no-unused-vars`, `no-shadow`) therefore see the real bindings. The module is shaped for linting, not type
 * checking: it has no types for `ctx` or `t` and never type-checks component props (decision 0060).
 *
 * Every emitter returns a `Build` closure. After the module is parsed, the closures pick their nodes out of
 * the ESTree by the virtual offsets they recorded and wrap them in `Whip*` nodes.
 */
import { child, children, optionalChild, type EsNode } from "./es-node";
import { createEmitter, emit, emitCode, emitMapped, emitted, type Emitter } from "./emitter";
import type { Segment } from "./mapping";
import type * as N from "./nodes";
import type { AttributeNode, Code, File, MarkupNode, Prop, Span, Template } from "./whip-ast";
import { propLocal } from "whippet-lang/compiler";

/** What the builder closures need from the parsed module. Implemented in `parse.ts`. */
export interface Resolver {
  /** The node of `type` that starts at virtual offset `at`. */
  at(at: number, type: string): EsNode;
  /** A template node covering the source range `[from, to)`. */
  make<T extends N.WhipNode>(node: Omit<T, "range" | "loc" | "parent">, from: number, to: number): T;
  /** Lets `getScope()` on `target` find the scopes the generated `synthetic` node created. */
  scope(synthetic: EsNode, target: N.WhipNode): void;
  /** Gives a node an explicit source range. */
  place(node: EsNode, from: number, to: number): void;
  /** Marks the variable declared by `identifier` as used: the compiler proves it is needed. */
  used(identifier: EsNode): void;
}

type Build<T> = (r: Resolver) => T;

/** The virtual module, its mapping table, and the builder for the final tree. */
export interface VirtualModule {
  readonly code: string;
  readonly segments: readonly Segment[];
  /** Builds the top-level statements and template nodes, in source order. */
  readonly build: Build<(EsNode | N.WhipNode)[]>;
}

interface Context {
  readonly e: Emitter;
  readonly source: string;
  /** `@await` blocks so far, for unique temporaries. */
  awaits: number;
}

const SHORTHAND = /[\w-]/;

/**
 * Builds the virtual module for a parsed file.
 *
 * @example
 * ```ts
 * const { file } = parse(source, "Card.whip");
 * const virtual = virtualModule(file, source);
 * virtual.code; // "const title: string = (..."
 * ```
 */
export function virtualModule(file: File, source: string): VirtualModule {
  const c: Context = { e: createEmitter(), source, awaits: 0 };
  const builds: Build<EsNode | N.WhipNode>[] = [];
  for (const statement of file.imports) builds.push(importDeclaration(c, statement.statement));
  if (file.props !== null) builds.push(props(c, file.props));
  if (file.route !== null) builds.push(route(c, file.route));
  if (file.server !== null) builds.push(server(c, file.server));
  if (file.client !== null) builds.push(client(c, file.client));
  const { style } = file;
  if (style !== null) {
    builds.push((r) =>
      r.make<N.WhipStyle>({ type: "WhipStyle", lang: style.lang, scoped: style.scoped }, ...range(style.span)),
    );
  }
  const body = markupList(c, file.body);
  return {
    code: emitted(c.e),
    segments: c.e.segments,
    build: (r) => [...builds.map((b) => b(r)), ...body(r)],
  };
}

function range(span: Span): [number, number] {
  return [span.start.offset, span.end.offset];
}

/** Offset of the name after `keyword` at `from`, as in `state draft`. */
function nameAfter(source: string, from: number, keyword: string): number {
  let i = from + keyword.length;
  while (source[i] === " " || source[i] === "\t") i++;
  return i;
}

// ---------------------------------------------------------------------------------------------------
// Expressions and sections
// ---------------------------------------------------------------------------------------------------

function expression(c: Context, code: Code): Build<EsNode> {
  const at = c.e.length;
  emit(c.e, "(");
  emitCode(c.e, code);
  // The line break keeps a trailing `//` comment in the code from swallowing the parenthesis.
  emit(c.e, "\n);\n");
  return (r) => child(r.at(at, "ExpressionStatement"), "expression");
}

function importDeclaration(c: Context, code: Code): Build<EsNode> {
  const at = c.e.length;
  emitCode(c.e, code);
  emit(c.e, "\n;\n");
  return (r) => {
    // The generated `;` has no position, so the statement takes the range of the code as written.
    const node = r.at(at, "ImportDeclaration");
    r.place(node, ...range(code.span));
    return node;
  };
}

/**
 * `const name: Type = (init);` and friends. Returns the identifier (without its type annotation, which is
 * returned separately so it is not visited twice), the type and the initializer.
 */
interface Declared {
  readonly id: EsNode;
  readonly typeAnnotation: EsNode | null;
  readonly init: EsNode | null;
}

function declaration(
  c: Context,
  keyword: "declare const" | "const" | "let",
  name: { readonly text: string; readonly at: number },
  type: Code | null,
  init: Code | null,
  whole: Span,
): Build<Declared> {
  const at = c.e.length;
  emit(c.e, `${keyword} `);
  emitMapped(c.e, name.text, name.at);
  if (type !== null) {
    emit(c.e, ": ");
    emitCode(c.e, type);
    emit(c.e, "\n");
  }
  if (init !== null) {
    emit(c.e, " = (");
    emitCode(c.e, init);
    emit(c.e, "\n)");
  }
  emit(c.e, ";\n");
  return (r) => {
    const statement = r.at(at, "VariableDeclaration");
    const declarator = children(statement, "declarations")[0];
    if (declarator === undefined) throw new Error("whippet eslint parser: empty declaration.");
    // Rules that remove an unused declaration (a suggestion of `no-unused-vars`) then remove the whole line.
    r.place(statement, ...range(whole));
    r.place(declarator, ...range(whole));
    const id = child(declarator, "id");
    const annotation = optionalChild(id, "typeAnnotation");
    id.typeAnnotation = undefined;
    r.place(id, name.at, name.at + name.text.length);
    return {
      id,
      typeAnnotation: annotation === null ? null : child(annotation, "typeAnnotation"),
      init: optionalChild(declarator, "init"),
    };
  };
}

/**
 * The `children: A | B` line (decision 0690) as a declared prop typed `A | B`: the template reads `children`, and
 * the listed imports count as used.
 */
function partsProp(parts: NonNullable<NonNullable<File["props"]>["parts"]>, source: string): Prop {
  const first = parts.components[0];
  const last = parts.components.at(-1);
  if (first === undefined || last === undefined)
    throw new Error("whippet eslint parser: a children: line without parts.");
  const span = { start: first.span.start, end: last.span.end };
  const code = source.slice(span.start.offset, span.end.offset);
  return {
    kind: "Prop",
    name: "children",
    type: { kind: "Code", code, span, lineStarts: [span.start.offset] },
    defaultValue: null,
    span: parts.span,
  };
}

function props(c: Context, section: NonNullable<File["props"]>): Build<N.WhipProps> {
  const declared = section.parts === undefined ? section.props : [...section.props, partsProp(section.parts, c.source)];
  const ordered = [...declared].sort((a, b) => a.span.start.offset - b.span.start.offset);
  const list = ordered.map((prop) => {
    // `class` is read as `className` (decision 0651); a rest prop's name follows its `...` (0652).
    const name = {
      text: propLocal(prop.name),
      at: prop.rest === true ? prop.type.span.start.offset : prop.span.start.offset,
    };
    const declared = declaration(
      c,
      prop.defaultValue === null ? "declare const" : "const",
      name,
      prop.type,
      prop.defaultValue,
      prop.span,
    );
    return (r: Resolver): N.WhipProp => {
      const d = declared(r);
      r.used(d.id);
      if (d.typeAnnotation === null) throw new Error("whippet eslint parser: a prop without a type.");
      return r.make<N.WhipProp>(
        { type: "WhipProp", id: d.id, typeAnnotation: d.typeAnnotation, defaultValue: d.init },
        ...range(prop.span),
      );
    };
  });
  return (r) => r.make<N.WhipProps>({ type: "WhipProps", props: list.map((b) => b(r)) }, ...range(section.span));
}

type LoadDeclaration = NonNullable<File["route"]>["loads"][number];

/** `const name = (expression);` for a `load`, in `@route` or `@server`. */
function load(c: Context, decl: LoadDeclaration): Build<N.WhipLoad> {
  const at = nameAfter(c.source, decl.span.start.offset, "load");
  const declared = declaration(c, "const", { text: decl.name, at }, null, decl.expression, decl.span);
  return (r) => {
    const d = declared(r);
    r.used(d.id);
    if (d.init === null) throw new Error("whippet eslint parser: a load without a value.");
    return r.make<N.WhipLoad>({ type: "WhipLoad", id: d.id, expression: d.init }, ...range(decl.span));
  };
}

/**
 * `@route`: `params` and `query` become constants initialised with their schema, so the loads and the
 * template see them declared; without a schema they are implicit names (see `parse.ts`).
 */
function route(c: Context, section: NonNullable<File["route"]>): Build<N.WhipRoute> {
  const schema = (node: NonNullable<File["route"]>["params"]): Build<Declared> | null =>
    node === null
      ? null
      : declaration(c, "const", { text: node.name, at: node.span.start.offset }, null, node.schema, node.span);
  const params = schema(section.params);
  const query = schema(section.query);
  const loads = section.loads.map((decl) => load(c, decl));
  return (r) => {
    const p = params?.(r) ?? null;
    const q = query?.(r) ?? null;
    if (p !== null) r.used(p.id);
    if (q !== null) r.used(q.id);
    return r.make<N.WhipRoute>(
      {
        type: "WhipRoute",
        params: p?.id ?? null,
        paramsSchema: p?.init ?? null,
        query: q?.id ?? null,
        querySchema: q?.init ?? null,
        loads: loads.map((b) => b(r)),
      },
      ...range(section.span),
    );
  };
}

type StateDeclaration = Extract<NonNullable<File["server"]>["declarations"][number], { kind: "State" }>;
type ActionDeclaration = Extract<NonNullable<File["server"]>["declarations"][number], { kind: "Action" }>;

function state(c: Context, decl: StateDeclaration, section: "server" | "client"): Build<N.WhipState> {
  const schema = decl.schema === null ? null : expression(c, decl.schema);
  const at = nameAfter(c.source, decl.span.start.offset, "state");
  const declared = declaration(c, "let", { text: decl.name, at }, decl.type, decl.init, decl.span);
  return (r) => {
    const s = schema === null ? null : schema(r);
    const d = declared(r);
    r.used(d.id);
    if (d.init === null) throw new Error("whippet eslint parser: a state without a value.");
    return r.make<N.WhipState>(
      { type: "WhipState", section, id: d.id, schema: s, typeAnnotation: d.typeAnnotation, init: d.init },
      ...range(decl.span),
    );
  };
}

function action(c: Context, decl: ActionDeclaration): Build<N.WhipAction> {
  const { source } = c;
  const schemas = decl.params.map((param) => expression(c, param.schema));
  const start = decl.span.start.offset;
  const nameAt = nameAfter(source, start, "action");
  const open = source.indexOf("(", nameAt + decl.name.length);
  const last = decl.params.at(-1);
  const close = source.indexOf(")", last === undefined ? open + 1 : last.schema.span.end.offset);
  const at = c.e.length;
  if (decl.body !== null && /\bawait\b/.test(decl.body.code)) emit(c.e, "async ");
  // `function` stands for the `action` keyword and the parentheses for the real ones, so rules that look for
  // a function's head tokens find them in the source.
  emitMapped(c.e, "function", start, start + "action".length);
  emit(c.e, " ");
  emitMapped(c.e, decl.name, nameAt);
  emitMapped(c.e, "(", open);
  decl.params.forEach((param, i) => {
    if (i > 0) emit(c.e, ", ");
    emitMapped(c.e, param.name, param.span.start.offset);
  });
  emitMapped(c.e, ")", close);
  emit(c.e, " {\n");
  if (decl.body !== null) emitCode(c.e, decl.body);
  emit(c.e, "\n}\n");
  return (r) => {
    const built = schemas.map((b) => b(r));
    const fn = r.at(at, "FunctionDeclaration");
    r.place(fn, ...range(decl.span));
    const body = child(fn, "body");
    if (decl.body === null) r.place(body, decl.span.end.offset, decl.span.end.offset);
    r.used(child(fn, "id"));
    return r.make<N.WhipAction>(
      { type: "WhipAction", name: decl.name, schemas: built, function: fn },
      ...range(decl.span),
    );
  };
}

function server(c: Context, section: NonNullable<File["server"]>): Build<N.WhipServer> {
  const list = section.declarations.map((decl): Build<N.WhipServer["body"][number]> => {
    switch (decl.kind) {
      case "Guard": {
        const e = expression(c, decl.expression);
        return (r) => r.make<N.WhipGuard>({ type: "WhipGuard", expression: e(r) }, ...range(decl.span));
      }
      case "Listen": {
        const e = expression(c, decl.expression);
        return (r) => r.make<N.WhipListen>({ type: "WhipListen", expression: e(r) }, ...range(decl.span));
      }
      case "Refresh":
        return (r) => r.make<N.WhipRefresh>({ type: "WhipRefresh", seconds: decl.seconds }, ...range(decl.span));
      case "State":
        return state(c, decl, "server");
      case "Load":
        return load(c, decl);
      case "Action":
        return action(c, decl);
    }
  });
  return (r) => r.make<N.WhipServer>({ type: "WhipServer", body: list.map((b) => b(r)) }, ...range(section.span));
}

function client(c: Context, section: NonNullable<File["client"]>): Build<N.WhipClient> {
  const lines = [
    ...section.states.map((decl) => ({ at: decl.span.start.offset, build: state(c, decl, "client") })),
    ...section.stores.map((line) => ({ at: line.span.start.offset, build: store(c, line) })),
    ...section.fetches.map((line) => ({ at: line.span.start.offset, build: fetchLine(c, line) })),
  ].sort((a, b) => a.at - b.at);
  return (r) =>
    r.make<N.WhipClient>({ type: "WhipClient", body: lines.map((line) => line.build(r)) }, ...range(section.span));
}

/**
 * `fetch name: Type = url, { options }`: declared like a state, with the URL as its value, so the names it reads
 * and the type's imports count as used; the options are an expression of their own.
 */
function fetchLine(c: Context, line: NonNullable<File["client"]>["fetches"][number]): Build<N.WhipFetch> {
  const at = nameAfter(c.source, line.span.start.offset, "fetch");
  const declared = declaration(c, "const", { text: line.name, at }, line.type, line.url, line.span);
  const options = line.options === null ? null : expression(c, line.options);
  return (r) => {
    const d = declared(r);
    r.used(d.id);
    if (d.init === null) throw new Error("whippet eslint parser: a fetch line without a URL.");
    return r.make<N.WhipFetch>(
      { type: "WhipFetch", id: d.id, typeAnnotation: d.typeAnnotation, url: d.init, options: options?.(r) ?? null },
      ...range(line.span),
    );
  };
}

/** `store name`: a reference to the imported store, so the import counts as used. */
function store(c: Context, line: NonNullable<File["client"]>["stores"][number]): Build<N.WhipStore> {
  const name = expression(c, {
    kind: "Code",
    code: line.name,
    span: line.nameSpan,
    lineStarts: [line.nameSpan.start.offset],
  });
  return (r) => r.make<N.WhipStore>({ type: "WhipStore", id: name(r) }, ...range(line.span));
}

// ---------------------------------------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------------------------------------

function template(c: Context, value: Template): Build<N.WhipTemplate> {
  const parts = value.parts.map((part) => (typeof part === "string" ? part : expression(c, part)));
  return (r) =>
    r.make<N.WhipTemplate>(
      { type: "WhipTemplate", parts: parts.map((part) => (typeof part === "string" ? part : part(r))) },
      ...range(value.span),
    );
}

function value(c: Context, v: Template | Code): Build<N.WhipTemplate | EsNode> {
  return v.kind === "Code" ? expression(c, v) : template(c, v);
}

function attribute(c: Context, a: AttributeNode): Build<N.WhipAttributeNode> {
  const span = range(a.span);
  switch (a.kind) {
    case "Attribute": {
      const v = a.value === null ? null : value(c, a.value);
      return (r) => r.make<N.WhipAttribute>({ type: "WhipAttribute", name: a.name, value: v?.(r) ?? null }, ...span);
    }
    case "Spread": {
      const e = expression(c, a.expression);
      return (r) => r.make<N.WhipSpread>({ type: "WhipSpread", argument: e(r) }, ...span);
    }
    case "ClassToggle": {
      const e = expression(c, a.expression);
      return (r) =>
        r.make<N.WhipClassToggle>({ type: "WhipClassToggle", className: a.className, expression: e(r) }, ...span);
    }
    case "StyleProperty": {
      const v = value(c, a.value);
      return (r) =>
        r.make<N.WhipStyleProperty>({ type: "WhipStyleProperty", property: a.property, value: v(r) }, ...span);
    }
    case "EventHandler": {
      const at = c.e.length;
      // `async` so a handler may `await`; the arrow itself is replaced by the template node.
      emit(c.e, "async ($event) => {\n");
      emitCode(c.e, a.handler);
      emit(c.e, "\n};\n");
      return (r) => {
        const arrow = child(r.at(at, "ExpressionStatement"), "expression");
        const param = children(arrow, "params")[0];
        if (param !== undefined) r.used(param);
        const node = r.make<N.WhipEventHandler>(
          {
            type: "WhipEventHandler",
            event: a.event,
            modifiers: [...a.modifiers],
            body: children(child(arrow, "body"), "body"),
          },
          ...span,
        );
        r.scope(arrow, node);
        return node;
      };
    }
    case "Binding": {
      const e = expression(c, a.target);
      return (r) => r.make<N.WhipBinding>({ type: "WhipBinding", property: a.property, target: e(r) }, ...span);
    }
    case "Transition": {
      const v = a.value === null ? null : value(c, a.value);
      const { direction, name } = a;
      return (r) =>
        r.make<N.WhipTransition>({ type: "WhipTransition", direction, name, value: v?.(r) ?? null }, ...span);
    }
    case "Animate": {
      const o = a.options === null ? null : expression(c, a.options);
      return (r) => r.make<N.WhipAnimate>({ type: "WhipAnimate", name: a.name, options: o?.(r) ?? null }, ...span);
    }
  }
}

/** Emits `{ ...children }` when there are children, so `@let` inside stays local. */
function block(c: Context, nodes: readonly MarkupNode[]): Build<{ block: EsNode | null; nodes: N.WhipMarkupNode[] }> {
  if (nodes.length === 0) return () => ({ block: null, nodes: [] });
  const at = c.e.length;
  emit(c.e, "{\n");
  const list = markupList(c, nodes);
  emit(c.e, "}\n");
  return (r) => ({ block: r.at(at, "BlockStatement"), nodes: list(r) });
}

function markupList(c: Context, nodes: readonly MarkupNode[]): Build<N.WhipMarkupNode[]> {
  const list = nodes.map((node) => markup(c, node));
  return (r) => list.map((b) => b(r));
}

/** End of the `tag.class#id` head, where `(`, a space or the line end follows. */
function headEnd(source: string, from: number): number {
  let i = from;
  while ((source[i] === "." || source[i] === "#") && SHORTHAND.test(source[i + 1] ?? "")) {
    i++;
    while (SHORTHAND.test(source[i] ?? "")) i++;
  }
  return i;
}

function markup(c: Context, node: MarkupNode): Build<N.WhipMarkupNode> {
  const span = range(node.span);
  switch (node.kind) {
    case "Element": {
      const tag = node.tag === undefined ? null : expression(c, node.tag);
      const attributes = node.attributes.map((a) => attribute(c, a));
      const content = block(c, node.children);
      const head = headEnd(c.source, node.nameSpan.end.offset);
      return (r) => {
        const { block: b, nodes } = content(r);
        const element = r.make<N.WhipElement>(
          {
            type: "WhipElement",
            name: node.name,
            nameRange: range(node.nameSpan),
            headEnd: head,
            classes: [...node.classes],
            elementId: node.id,
            tag: tag === null ? null : tag(r),
            attributes: attributes.map((a) => a(r)),
            children: nodes,
          },
          ...span,
        );
        if (b !== null) r.scope(b, element);
        return element;
      };
    }
    case "ComponentCall":
      return componentCall(c, node);
    case "Text": {
      const content = template(c, node.content);
      return (r) => r.make<N.WhipText>({ type: "WhipText", source: node.source, content: content(r) }, ...span);
    }
    case "Markdown": {
      const content = template(c, node.content);
      return (r) => r.make<N.WhipMarkdown>({ type: "WhipMarkdown", content: content(r) }, ...span);
    }
    case "RawHtml": {
      const e = expression(c, node.expression);
      return (r) => r.make<N.WhipRawHtml>({ type: "WhipRawHtml", expression: e(r) }, ...span);
    }
    case "If":
      return ifNode(c, node);
    case "For":
      return forNode(c, node);
    case "Await":
      return awaitNode(c, node);
    case "Match":
      return matchNode(c, node);
    case "Let": {
      const at = nameAfter(c.source, node.span.start.offset, "@let");
      const declared = declaration(c, "const", { text: node.name, at }, null, node.value, node.span);
      return (r) => {
        const d = declared(r);
        if (d.init === null) throw new Error("whippet eslint parser: @let without a value.");
        return r.make<N.WhipLet>({ type: "WhipLet", id: d.id, init: d.init }, ...span);
      };
    }
    case "LocalComponent":
      return localComponent(c, node);
    case "Children": {
      // `@children part.content` (decision 0690).
      if (node.expression === undefined) {
        return (r) => r.make<N.WhipChildren>({ type: "WhipChildren", expression: null }, ...span);
      }
      const e = expression(c, node.expression);
      return (r) => r.make<N.WhipChildren>({ type: "WhipChildren", expression: e(r) }, ...span);
    }
    case "Render":
      return (r) => r.make<N.WhipRender>({ type: "WhipRender", name: node.name }, ...span);
    case "Doctype":
      return (r) => r.make<N.WhipDoctype>({ type: "WhipDoctype" }, ...span);
    case "WhippetHead":
      return (r) => r.make<N.WhipHead>({ type: "WhipHead" }, ...span);
  }
}

function componentCall(c: Context, node: Extract<MarkupNode, { kind: "ComponentCall" }>): Build<N.WhipComponentCall> {
  const at = c.e.length;
  emit(c.e, "(");
  emitMapped(c.e, node.name, node.nameSpan.start.offset);
  emit(c.e, ");\n");
  const attributes = node.attributes.map((a) => attribute(c, a));
  const content = block(c, node.children);
  const slots = node.slots.map((slot) => {
    const slotContent = block(c, slot.children);
    return (r: Resolver): N.WhipSlot => {
      const { block: b, nodes } = slotContent(r);
      const built = r.make<N.WhipSlot>({ type: "WhipSlot", name: slot.name, children: nodes }, ...range(slot.span));
      if (b !== null) r.scope(b, built);
      return built;
    };
  });
  return (r) => {
    const callee = child(r.at(at, "ExpressionStatement"), "expression");
    const { block: b, nodes } = content(r);
    const call = r.make<N.WhipComponentCall>(
      {
        type: "WhipComponentCall",
        callee,
        attributes: attributes.map((a) => a(r)),
        children: nodes,
        slots: slots.map((s) => s(r)),
      },
      ...range(node.span),
    );
    if (b !== null) r.scope(b, call);
    return call;
  };
}

function ifNode(c: Context, node: Extract<MarkupNode, { kind: "If" }>): Build<N.WhipIf> {
  const branches = node.branches.map((branch, i) => {
    if (i > 0) emit(c.e, " else ");
    let test: Build<EsNode> | null = null;
    if (branch.test !== null) {
      const ifAt = c.e.length;
      emit(c.e, "if ((");
      emitCode(c.e, branch.test);
      emit(c.e, "\n)) ");
      test = (r) => child(r.at(ifAt, "IfStatement"), "test");
    }
    const at = c.e.length;
    emit(c.e, "{\n");
    const list = markupList(c, branch.children);
    emit(c.e, "}");
    return (r: Resolver): N.WhipIfBranch => {
      const built = r.make<N.WhipIfBranch>(
        { type: "WhipIfBranch", test: test?.(r) ?? null, children: list(r) },
        ...range(branch.span),
      );
      r.scope(r.at(at, "BlockStatement"), built);
      return built;
    };
  });
  emit(c.e, "\n");
  return (r) => r.make<N.WhipIf>({ type: "WhipIf", branches: branches.map((b) => b(r)) }, ...range(node.span));
}

function forNode(c: Context, node: Extract<MarkupNode, { kind: "For" }>): Build<N.WhipFor> {
  const at = c.e.length;
  emit(c.e, "for (const ");
  emitCode(c.e, node.item);
  emit(c.e, "\n of (");
  emitCode(c.e, node.iterable);
  emit(c.e, "\n)) {\n");
  const { index } = node;
  if (index !== null) {
    emit(c.e, "const ");
    emitMapped(c.e, index, c.source.indexOf(index, node.item.span.end.offset));
    emit(c.e, " = 0;\n");
  }
  const key = node.key === null ? null : expression(c, node.key);
  const list = markupList(c, node.children);
  emit(c.e, "}\n");
  const empty = node.empty === null ? null : block(c, node.empty);
  return (r) => {
    const loop = r.at(at, "ForOfStatement");
    const declarator = children(child(loop, "left"), "declarations")[0];
    if (declarator === undefined) throw new Error("whippet eslint parser: @for without a variable.");
    const body = child(loop, "body");
    let indexId: EsNode | null = null;
    if (index !== null) {
      const first = children(body, "body")[0];
      const indexDeclarator = first === undefined ? undefined : children(first, "declarations")[0];
      if (indexDeclarator !== undefined) indexId = child(indexDeclarator, "id");
    }
    const built = r.make<N.WhipFor>(
      {
        type: "WhipFor",
        item: child(declarator, "id"),
        index: indexId,
        iterable: child(loop, "right"),
        key: key?.(r) ?? null,
        children: list(r),
        empty: empty === null ? null : empty(r).nodes,
      },
      ...range(node.span),
    );
    r.scope(loop, built);
    r.scope(body, built);
    return built;
  };
}

/**
 * `@await` (decision 0740): the value goes into a temporary, so the content's block can declare the loaded value
 * under the same name, as the compiled module's closure parameter does.
 */
function awaitNode(c: Context, node: Extract<MarkupNode, { kind: "Await" }>): Build<N.WhipAwait> {
  c.awaits += 1;
  const temp = `$$await${String(c.awaits)}`;
  const valueAt = c.e.length;
  emit(c.e, `{\nconst ${temp} = (`);
  emitCode(c.e, node.value);
  emit(c.e, "\n);\n");
  const contentAt = c.e.length;
  emit(c.e, "{\n");
  if (node.name !== "") {
    emit(c.e, "const ");
    emitMapped(c.e, node.name, node.nameSpan.start.offset);
    // The name is part of the syntax, not a choice, so content that does not read it is no unused variable.
    emit(c.e, ` = ${temp};\nvoid ${node.name};\n`);
  }
  const list = markupList(c, node.children);
  emit(c.e, "}\n");
  const pending = node.pending === null ? null : block(c, node.pending);
  const caughtAt = c.e.length;
  let caught: Build<N.WhipMarkupNode[]> | null = null;
  const error = node.catch?.error ?? null;
  if (node.catch !== null) {
    emit(c.e, "{\n");
    if (error !== null) {
      emit(c.e, "const ");
      // The `@catch` line follows the last line of the content or the `@pending` branch.
      const before = (node.pending ?? node.children).at(-1)?.span.end.offset ?? node.span.start.offset;
      emitMapped(c.e, error, c.source.indexOf(error, c.source.indexOf("@catch", before) + "@catch".length));
      // As the loaded value's name: a declaration ESLint must not offer to remove, since it has no line of its own.
      emit(c.e, `: unknown = ${temp};\nvoid ${error};\n`);
    }
    caught = markupList(c, node.catch.children);
    emit(c.e, "}\n");
  }
  emit(c.e, "}\n");
  return (r) => {
    const declared = (at: number): EsNode | null => {
      const first = children(r.at(at, "BlockStatement"), "body")[0];
      const declarator = first?.type === "VariableDeclaration" ? children(first, "declarations")[0] : undefined;
      return declarator === undefined ? null : child(declarator, "id");
    };
    const outer = r.at(valueAt, "BlockStatement");
    const valueDeclarator = children(children(outer, "body")[0] ?? outer, "declarations")[0];
    if (valueDeclarator === undefined) throw new Error("whippet eslint parser: @await without a value.");
    const content = r.at(contentAt, "BlockStatement");
    const built = r.make<N.WhipAwait>(
      {
        type: "WhipAwait",
        value: child(valueDeclarator, "init"),
        name: node.name === "" ? null : declared(contentAt),
        children: list(r),
        pending: pending === null ? null : pending(r).nodes,
        error: error === null ? null : declared(caughtAt),
        caught: caught === null ? null : caught(r),
      },
      ...range(node.span),
    );
    r.scope(content, built);
    if (caught !== null) r.scope(r.at(caughtAt, "BlockStatement"), built);
    return built;
  };
}

function matchNode(c: Context, node: Extract<MarkupNode, { kind: "Match" }>): Build<N.WhipMatch> {
  const at = c.e.length;
  emit(c.e, "switch ((");
  emitCode(c.e, node.subject);
  emit(c.e, "\n)) {\n");
  const cases = node.cases.map((matchCase) => {
    const caseAt = c.e.length;
    emit(c.e, "case (");
    emitCode(c.e, matchCase.test);
    emit(c.e, "\n): {\n");
    const list = markupList(c, matchCase.children);
    emit(c.e, "}\n");
    return (r: Resolver): N.WhipMatchCase => {
      const switchCase = r.at(caseAt, "SwitchCase");
      const test = child(switchCase, "test");
      const built = r.make<N.WhipMatchCase>(
        { type: "WhipMatchCase", test, children: list(r) },
        ...range(matchCase.span),
      );
      const consequent = children(switchCase, "consequent")[0];
      if (consequent !== undefined) r.scope(consequent, built);
      return built;
    };
  });
  let defaultCase: Build<N.WhipMarkupNode[]> | null = null;
  if (node.defaultCase !== null) {
    emit(c.e, "default: {\n");
    defaultCase = markupList(c, node.defaultCase);
    emit(c.e, "}\n");
  }
  emit(c.e, "}\n");
  return (r) => {
    const statement = r.at(at, "SwitchStatement");
    const built = r.make<N.WhipMatch>(
      {
        type: "WhipMatch",
        subject: child(statement, "discriminant"),
        cases: cases.map((b) => b(r)),
        defaultCase: defaultCase?.(r) ?? null,
      },
      ...range(node.span),
    );
    r.scope(statement, built);
    return built;
  };
}

function localComponent(
  c: Context,
  node: Extract<MarkupNode, { kind: "LocalComponent" }>,
): Build<N.WhipLocalComponent> {
  const at = c.e.length;
  // `async` so `await` parses in its markup; the function itself is replaced by the template node.
  emit(c.e, "async function ");
  emitMapped(c.e, node.name, nameAfter(c.source, node.span.start.offset, "@component"));
  emit(c.e, "(");
  emitCode(c.e, node.params);
  emit(c.e, "\n) {\n");
  const list = markupList(c, node.children);
  emit(c.e, "}\n");
  return (r) => {
    const fn = r.at(at, "FunctionDeclaration");
    const built = r.make<N.WhipLocalComponent>(
      { type: "WhipLocalComponent", id: child(fn, "id"), params: children(fn, "params"), children: list(r) },
      ...range(node.span),
    );
    r.scope(fn, built);
    return built;
  };
}
