/**
 * Shadow code for the sections before the markup: imports, props, `@route`, `@server` and `@client`, and the
 * parameter lists of `@component` declarations.
 *
 * `@server` and `@client` are typed as far as their meaning is settled: states are `let` variables (schema
 * states get the schema's static type), loads are awaited constants, actions are async functions whose
 * parameters have their schema types, and the built-ins (`ctx`, `t`, `fail`, `dispatch`, `redirect`,
 * `errors`, `pending`) have declared types (decision 0052). Since live components, `errors` has exactly the keys
 * of the `fail()` calls and `pending()` takes only this component's actions (decision 0171). Where code runs is
 * decided by analysis, not by the type checker.
 */
import type { Code, EventDeclaration, Fetch, File, LocalComponent, Prop, RouteSchema, State } from "../ast";
import { failKeys } from "../live/errors";
import { sourceOffset } from "../parse/code";
import { splitParams, type Param } from "../codegen/scan";
import { propLocal } from "../props";
import { emit, emitCode, emitExpression, emitMapped, emitName, fresh, type Emitter } from "./emitter";

/** Copies each `@import` statement, mapped, ending with a semicolon. */
export function emitImports(e: Emitter, file: File): void {
  for (const node of file.imports) {
    emitCode(e, node.statement);
    emit(e, "\n;\n");
  }
}

/**
 * `{ readonly name: Type; readonly other?: Type }` with each type mapped to `@props`. Each declared event is an
 * optional `"on:name"` handler whose `$event` is a `CustomEvent` of its detail type (decision 0671).
 */
export function emitPropsType(e: Emitter, props: readonly Prop[], events: readonly EventDeclaration[] = []): void {
  if (props.length === 0 && events.length === 0) {
    emit(e, "Record<string, never>");
    return;
  }
  emit(e, "{\n");
  for (const event of events) {
    emit(e, "readonly ");
    emitMapped(e, JSON.stringify(`on:${event.name}`), event.nameSpan.start.offset, event.nameSpan.end.offset);
    emit(e, "?: ($event: CustomEvent<");
    emitCode(e, event.type);
    emit(e, "\n>) => unknown;\n");
  }
  for (const prop of props) {
    // A rest prop (decision 0652) takes every other attribute of a call.
    if (prop.rest === true) {
      emit(e, "readonly [attribute: string]: unknown\n;\n");
      continue;
    }
    emit(e, "readonly ");
    emitMapped(e, prop.name, prop.span.start.offset, prop.span.start.offset + prop.name.length);
    emit(e, prop.defaultValue === null ? ": " : "?: ");
    emitCode(e, prop.type);
    emit(e, "\n;\n");
  }
  emit(e, "}");
}

/**
 * `const { a, b = (default) } = $$input;` so each default is checked against its prop type; `let` when a bindable
 * prop (decision 0671) may be changed by a handler.
 */
export function emitPropsDestructure(e: Emitter, props: readonly Prop[], mutable = false): void {
  if (props.length === 0) return;
  emit(e, mutable ? "let {\n" : "const {\n");
  // A rest element must come last in a destructuring, wherever its line is.
  const ordered = [...props.filter((prop) => prop.rest !== true), ...props.filter((prop) => prop.rest === true)];
  for (const prop of ordered) {
    if (prop.rest === true) {
      emit(e, "...");
      emitMapped(e, prop.name, prop.type.span.start.offset, prop.type.span.end.offset);
      emit(e, "\n");
      continue;
    }
    // `class` is read as `className` (decision 0651).
    if (propLocal(prop.name) !== prop.name) emit(e, `${prop.name}: `);
    emitMapped(e, propLocal(prop.name), prop.span.start.offset, prop.span.start.offset + prop.name.length);
    if (prop.defaultValue !== null) {
      emit(e, " = ");
      emitExpression(e, prop.defaultValue);
    }
    emit(e, ",\n");
  }
  // The annotation makes TypeScript check each default against its prop type.
  emit(e, "}: $$Props = $$input;\n");
}

function emitState(e: Emitter, state: State): void {
  const end = (state.schema ?? state.type ?? state.init).span.start.offset;
  let annotation: string | null = null;
  if (state.schema !== null) {
    annotation = fresh(e, "schema");
    emit(e, `const ${annotation} = `);
    emitExpression(e, state.schema);
    emit(e, ";\n");
  }
  // `$$state<T>(init)` instead of `let name: T = init`: actions change state, so the template must not
  // narrow `form: Form | null = null` to `null`.
  emit(e, "let ");
  emitName(e, state.name, state.span.start.offset, end);
  emit(e, " = $$state");
  if (annotation !== null) {
    emit(e, `<$$Static<typeof ${annotation}>>`);
  } else if (state.type !== null) {
    emit(e, "<");
    emitCode(e, state.type);
    emit(e, "\n>");
  }
  emitExpression(e, state.init);
  emit(e, ";\n");
}

/** Declarations of `@server`: the built-ins first, then each declaration in source order. */
export function emitServer(e: Emitter, file: File): void {
  if (file.server === null) return;
  emit(e, "const { ctx, t, fail, dispatch, redirect } = $$server();\n");
  const keys = failKeys(file);
  const keyType =
    keys === null ? "string" : keys.length === 0 ? "never" : keys.map((k) => JSON.stringify(k)).join(" | ");
  emit(e, `const errors = $$errors<${keyType}>();\n`);
  // Action functions are hoisted, so their types can be named before they are declared.
  const actions = file.server.declarations.flatMap((d) => (d.kind === "Action" ? [`typeof ${d.name}`] : []));
  emit(e, `const pending = $$pending<${actions.length === 0 ? "never" : actions.join(" | ")}>();\n`);
  for (const declaration of file.server.declarations) {
    switch (declaration.kind) {
      case "Guard":
        emit(e, "await ");
        emitExpression(e, declaration.expression);
        emit(e, ";\n");
        break;
      case "Refresh":
        // A literal interval the parser already checked; nothing for TypeScript to type (decision 0535).
        break;
      case "Listen":
        emit(e, "$$listen(");
        emitExpression(e, declaration.expression);
        emit(e, ");\n");
        break;
      case "State":
        emitState(e, declaration);
        break;
      case "Load":
        emit(e, "const ");
        emitName(e, declaration.name, declaration.span.start.offset, declaration.expression.span.start.offset);
        emit(e, " = await ");
        emitExpression(e, declaration.expression);
        emit(e, ";\n");
        break;
      case "Action": {
        const schemas = declaration.params.map((param) => {
          const name = fresh(e, "schema");
          emit(e, `const ${name} = `);
          emitExpression(e, param.schema);
          emit(e, ";\n");
          return name;
        });
        emit(e, "async function ");
        emitName(e, declaration.name, declaration.span.start.offset, declaration.span.end.offset);
        emit(e, "(");
        declaration.params.forEach((param, index) => {
          emitMapped(e, param.name, param.span.start.offset, param.span.start.offset + param.name.length);
          emit(e, `: $$Static<typeof ${schemas[index] ?? ""}>, `);
        });
        emit(e, ") {\n");
        if (declaration.body !== null) emitCode(e, declaration.body);
        emit(e, "\n}\n");
        break;
      }
    }
  }
}

/** The type of `params` or `query` when `@route` gives no schema: what Elysia passes in. */
const RAW_INPUT = {
  params: "Readonly<Record<string, string>>",
  query: "Readonly<Record<string, string | undefined>>",
} as const;

function emitRouteInput(e: Emitter, name: RouteSchema["name"], node: RouteSchema | null): void {
  let type: string = RAW_INPUT[name];
  if (node !== null) {
    const schema = fresh(e, "schema");
    emit(e, `const ${schema} = `);
    emitExpression(e, node.schema);
    emit(e, ";\n");
    type = `$$Static<typeof ${schema}>`;
  }
  emit(e, "const ");
  if (node === null) emit(e, name);
  else emitMapped(e, name, node.span.start.offset, node.span.start.offset + name.length);
  emit(e, ` = $$input<${type}>();\n`);
}

/**
 * `@route` as a module-level async function, so its built-ins (`ctx`, `t`, `redirect`, `notFound`) stay out of
 * the template's scope and cannot clash with those of `@server`. `params` and `query` have the static type of
 * their schema; each load is an awaited constant that sees the ones before it (decision 0110).
 */
export function emitRoute(e: Emitter, file: File): void {
  const route = file.route;
  if (route === null) return;
  emit(e, "async function $$routeLoad() {\nconst { ctx, t, redirect, notFound, defer } = $$route();\n");
  emitRouteInput(e, "params", route.params);
  emitRouteInput(e, "query", route.query);
  for (const load of route.loads) {
    emit(e, "const ");
    emitName(e, load.name, load.span.start.offset, load.expression.span.start.offset);
    emit(e, " = await ");
    emitExpression(e, load.expression);
    emit(e, ";\n");
  }
  const names = ["params", "query", ...route.loads.map((load) => load.name)];
  emit(e, `return { ${names.join(", ")} };\n}\n`);
}

/** Brings what `@route` returns into the template's scope. */
export function emitRouteData(e: Emitter, file: File): void {
  const route = file.route;
  if (route === null) return;
  const names = ["params", "query", ...route.loads.map((load) => load.name)];
  emit(e, `const { ${names.join(", ")} } = await $$routeLoad();\n`);
}

/** `@client` states, which the template reads like server state, and each `store` line's check. */
export function emitClient(e: Emitter, file: File): void {
  for (const line of file.client?.stores ?? []) {
    emit(e, "$$store(");
    const { start, end } = line.nameSpan;
    emitMapped(e, line.name, start.offset, end.offset, { kind: "store", name: line.name });
    emit(e, ");\n");
  }
  for (const state of file.client?.states ?? []) emitState(e, state);
  for (const line of file.client?.fetches ?? []) emitFetch(e, line);
}

/**
 * `const posts = $$fetch<Post[]>(() => (url), () => ({ ... }))` for a `fetch` line (decision 0500): the URL must be
 * text or a URL, the options are checked against `FetchOptions`, and the result is typed by the annotation.
 */
function emitFetch(e: Emitter, line: Fetch): void {
  emit(e, "const ");
  emitName(e, line.name, line.span.start.offset, (line.type ?? line.url).span.start.offset);
  emit(e, " = $$fetch");
  if (line.type !== null) {
    emit(e, "<");
    emitCode(e, line.type);
    emit(e, "\n>");
  }
  emit(e, "(() => ");
  emitExpression(e, line.url);
  if (line.options !== null) {
    emit(e, ", () => ");
    emitExpression(e, line.options);
  }
  emit(e, ");\n");
}

/** The source range of `[start, end)` inside embedded code, as source offsets. */
function sourceRange(code: Code, start: number, end: number): { start: number; end: number } {
  return { start: sourceOffset(code, start), end: sourceOffset(code, end) };
}

/** Writes the part of a parameter list at `[at, at + length)` of `code.code`, mapped to the source. */
function emitParamPart(e: Emitter, code: Code, at: number, length: number): void {
  const range = sourceRange(code, at, at + length);
  emitMapped(e, e.source.slice(range.start, range.end), range.start, range.end);
}

/** Offset of `part` in a parameter of `code`, searching after the parameter name. */
function partAt(code: Code, param: Param, part: string): number {
  return code.code.indexOf(part, param.offset + param.name.length);
}

/**
 * Writes `const Name = $$local(async ({ a, b = (default) }: { readonly a: A; readonly b?: B }) => {`; the
 * caller writes the body and closes it. A parameter with a default and no type gets the type of its default,
 * held in a variable written first, because a type cannot name an expression.
 *
 * @example
 * ```ts
 * emitLocalHead(e, node);
 * emitNodes(e, node.children);
 * emit(e, "});\n");
 * ```
 */
export function emitLocalHead(e: Emitter, node: LocalComponent): void {
  const result = splitParams(node.params.code);
  // Analysis reports a parameter list it cannot split (WHIP2008); its body is still checked, without props.
  const params = "params" in result ? result.params : [];
  const code = node.params;
  const inferred = new Map<string, string>();
  for (const param of params) {
    if (param.type !== null || param.defaultValue === null) continue;
    const name = fresh(e, "default");
    inferred.set(param.name, name);
    emit(e, `let ${name} = $$state((`);
    emitParamPart(e, code, partAt(code, param, param.defaultValue), param.defaultValue.length);
    emit(e, "\n));\n");
  }
  emit(e, "const ");
  emitName(e, node.name, node.span.start.offset, code.span.start.offset);
  emit(e, " = $$local(async (");
  if (params.length === 0) {
    emit(e, "$$input: Record<string, never>");
  } else {
    emit(e, "{\n");
    for (const param of params) {
      emitParamPart(e, code, param.offset, param.name.length);
      const variable = inferred.get(param.name);
      if (variable !== undefined) {
        emit(e, ` = ${variable}`);
      } else if (param.defaultValue !== null) {
        emit(e, " = (");
        emitParamPart(e, code, partAt(code, param, param.defaultValue), param.defaultValue.length);
        emit(e, "\n)");
      }
      emit(e, ",\n");
    }
    emit(e, "}: {\n");
    for (const param of params) {
      emit(e, `readonly ${param.name}${param.optional || param.defaultValue !== null ? "?" : ""}: `);
      const variable = inferred.get(param.name);
      if (param.type !== null) emitParamPart(e, code, partAt(code, param, param.type), param.type.length);
      else emit(e, variable === undefined ? "unknown" : `typeof ${variable}`);
      emit(e, "\n;\n");
    }
    emit(e, "}");
  }
  emit(e, ") => {\n");
}

/**
 * `type $$Events`, the declared events by name with their detail types (decision 0671), and for a component without
 * `@server` the `dispatch` its handlers call: a declared event needs a detail of its type, any other name any detail.
 * Written after `type $$Props = {...}`, whose `;` it starts with; the caller ends the last statement.
 */
export function emitEvents(e: Emitter, file: File): void {
  emit(e, ";\ntype $$Events = {\n");
  for (const event of file.props?.events ?? []) {
    emit(e, `readonly ${JSON.stringify(event.name)}: `);
    emitCode(e, event.type);
    emit(e, "\n;\n");
  }
  emit(e, "}");
  const imported = file.imports.some((node) => /\bdispatch\b/.test(node.statement.code));
  if (file.server !== null || imported) return;
  emit(
    e,
    ";\ndeclare function dispatch<K extends string>(event: K, ...detail: K extends keyof $$Events ? [detail: $$Events[K]] : [detail?: unknown]): void",
  );
}
