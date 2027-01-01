/**
 * Code generation for `@server` (decisions 0170 and 0171): the `live` definition of a component.
 *
 * Schemas are built from Elysia's `t`, passed into a factory so a user import named `t` cannot clash. Each part
 * the server calls (`init`, `guard`, `load`, every action's `run`, `render`) is a function of the env that starts
 * with the same names in scope as the shadow gives the type checker: `ctx`, `fail`, `dispatch`, `redirect`, the
 * props with their defaults, and, where they have values, the state and the loads.
 *
 * Action bodies are the author's TypeScript with one change: every reference to a server state, found by scope
 * analysis, reads and writes `$s.name`, the env's state record, so assignments reach the snapshot. Locals and
 * parameters that hide a state keep their own meaning.
 */
import type { Action, File, State } from "../ast";
import { propKey } from "../codegen/attributes";
import { createWriter, flush, line, type Writer } from "../codegen/writer";
import { eachChild, parseCode, type AstNode } from "../ts";
import type { FileNames } from "./names";
import { freeReferences } from "./scope";

/** What the live parts need from the component's own code generation. */
export interface LiveInput {
  readonly file: File;
  readonly names: FileNames;
  /**
   * The paths the template binds, from the file before the browser plan turned bindings on elements with browser
   * handlers into attributes (decision 0877).
   */
  readonly bound: readonly string[];
  /** `const { a, b = (1) } = …;` without the right-hand side, or `null` without props. */
  readonly props: string | null;
  /** `const name = (init);` for each client state, which the markup reads like server values (decision 0261). */
  readonly client: readonly string[];
  /** Emits the markup into a writer whose scope already has every name the template may use. */
  readonly markup: (w: Writer) => void;
  readonly counter: { next: number };
}

/** Code as an operand, safe against a trailing `//` comment. */
function operand(code: string): string {
  return `(${code}${code.includes("//") ? "\n" : ""})`;
}

function states(file: File): State[] {
  return (file.server?.declarations ?? []).filter((d): d is State => d.kind === "State");
}

function declarations<K extends "Guard" | "Listen" | "Load" | "Action">(
  file: File,
  kind: K,
): Extract<NonNullable<File["server"]>["declarations"][number], { kind: K }>[] {
  return (file.server?.declarations ?? []).filter(
    (d): d is Extract<NonNullable<File["server"]>["declarations"][number], { kind: K }> => d.kind === kind,
  );
}

/** The opening of a part: built-ins, then props with defaults. */
function prologue(w: Writer, input: LiveInput, extra: readonly string[] = []): void {
  line(w, `const { ctx, fail, dispatch, redirect${extra.map((name) => `, ${name}`).join("")} } = $env;`);
  if (input.props !== null) line(w, `${input.props} = $env.props as $Props;`);
}

function returned(names: readonly string[]): string {
  return names.length === 0 ? "return {};" : `return { ${names.join(", ")} };`;
}

function destructure(w: Writer, names: readonly string[], from: string): void {
  if (names.length > 0) line(w, `const { ${names.map(propKey).join(", ")} } = ${from};`);
}

/** A rewritten action body, and the lines that continue a template literal, whose leading spaces are text. */
export interface ActionBody {
  readonly code: string;
  readonly verbatim: ReadonlySet<number>;
}

/** Line numbers (0-based) of `code` that start inside a template literal of `tree`. */
function templateLines(code: string, tree: AstNode, out = new Set<number>()): Set<number> {
  if (tree.type === "TemplateLiteral") {
    for (let i = code.indexOf("\n", tree.start); i !== -1 && i < tree.end; i = code.indexOf("\n", i + 1)) {
      out.add(code.slice(0, i + 1).split("\n").length - 1);
    }
  }
  eachChild(tree, (child) => templateLines(code, child, out));
  return out;
}

/**
 * An action body with every free reference to a server state rewritten to `$s.name`. Parameters are bound
 * around the body, so a parameter named like a state hides it. Replacements never add line breaks, so line
 * numbers stay those of the source.
 *
 * @example
 * ```ts
 * actionBody(action, names).code; // "$s.page = target" for `page = target`
 * ```
 */
export function actionBody(action: Action, names: FileNames): ActionBody {
  const body = action.body;
  if (body === null) return { code: "", verbatim: new Set() };
  const tree = parseCode(body.code, "statements");
  if (tree === null) return { code: body.code, verbatim: new Set() };
  const params = action.params.map((param) => param.name);
  let out = "";
  let at = 0;
  for (const ref of freeReferences(tree, params)) {
    if (names.kinds.get(ref.name) !== "state") continue;
    const target = `$s.${ref.name}`;
    out += body.code.slice(at, ref.start) + (ref.shorthand ? `${ref.name}: ${target}` : target);
    at = ref.end;
  }
  return { code: out + body.code.slice(at), verbatim: templateLines(body.code, tree) };
}

function part(w: Writer, header: string, body: () => void): void {
  line(w, `${header} {`);
  w.indent += 1;
  body();
  flush(w);
  w.indent -= 1;
  line(w, "},");
}

function emitInit(w: Writer, input: LiveInput): void {
  const list = states(input.file);
  part(w, "async init($env: $w.LiveEnv): Promise<Record<string, unknown>>", () => {
    prologue(w, input);
    for (const state of list) line(w, `const ${state.name} = await ${operand(state.init.code)};`);
    line(w, returned(list.map((state) => state.name)));
  });
}

function emitGuard(w: Writer, input: LiveInput): void {
  part(w, "async guard($env: $w.LiveEnv): Promise<void>", () => {
    prologue(w, input);
    for (const guard of declarations(input.file, "Guard")) line(w, `await ${operand(guard.expression.code)};`);
  });
}

/** `topics` only for a component with `listen` lines, so other components compile exactly as before. */
function emitTopics(w: Writer, input: LiveInput): void {
  const listens = declarations(input.file, "Listen");
  if (listens.length === 0) return;
  part(w, "async topics($env: $w.LiveEnv): Promise<readonly unknown[]>", () => {
    prologue(w, input);
    line(w, `return [${listens.map((listen) => operand(listen.expression.code)).join(", ")}];`);
  });
}

function emitLoad(w: Writer, input: LiveInput): void {
  const loads = declarations(input.file, "Load");
  part(w, "async load($env: $w.LiveEnv): Promise<Record<string, unknown>>", () => {
    prologue(w, input);
    destructure(
      w,
      states(input.file).map((state) => state.name),
      "$env.state",
    );
    for (const load of loads) line(w, `const ${load.name} = await ${operand(load.expression.code)};`);
    line(w, returned(loads.map((load) => load.name)));
  });
}

function emitAction(w: Writer, input: LiveInput, action: Action): void {
  const params = action.params.map((param) => operand(param.schema.code));
  part(w, `${propKey(action.name)}:`, () => {
    line(w, `params: [${params.join(", ")}],`);
    part(w, "async run($env: $w.LiveEnv, $args: unknown[]): Promise<unknown>", () => {
      prologue(w, input);
      line(w, "const $s = $env.state;");
      if (action.params.length > 0) {
        line(w, `const [${action.params.map((param) => param.name).join(", ")}] = $args;`);
      }
      const body = actionBody(action, input.names);
      flush(w);
      if (body.code === "") return;
      body.code.split("\n").forEach((text, index) => {
        // Inside a template literal the leading spaces are part of the string, so those lines stay as written.
        w.lines.push(body.verbatim.has(index) ? text : `${"  ".repeat(w.indent)}${text}`);
      });
    });
  });
}

function emitRender(w: Writer, input: LiveInput): void {
  part(w, "async render($env: $w.LiveEnv): Promise<string>", () => {
    prologue(w, input, ["errors"]);
    destructure(
      w,
      states(input.file).map((state) => state.name),
      "$env.state",
    );
    destructure(
      w,
      declarations(input.file, "Load").map((load) => load.name),
      "$env.loads",
    );
    for (const statement of input.client) line(w, statement);
    // Nested components get the request context; a live component has no default content or slots (0180).
    line(w, "const $ctx: $w.RenderContext = { children: null, slots: {}, context: $env.ctx };");
    // The live root counts as one browser root around its markup (decision 0672).
    line(w, "const $$d = 1, $$p = 1;");
    line(w, `let $o = "";`);
    input.markup(w);
    line(w, "return $o;");
  });
}

/**
 * The module-level `const $live = …;` of a live component, as lines.
 *
 * @example
 * ```ts
 * const lines = liveDefinition({ file, names, bound: boundPaths(file), props: null, markup: (w) => emitNodes(w, file.body, options), counter });
 * ```
 */
export function liveDefinition(input: LiveInput): string[] {
  const w = createWriter(0, input.counter);
  line(w, "const $live: $w.LiveDefinition = ((t: typeof $t): $w.LiveDefinition => ({");
  w.indent += 1;
  const schemas = states(input.file).map(
    (state) => `${propKey(state.name)}: ${state.schema === null ? "null" : operand(state.schema.code)}`,
  );
  line(w, schemas.length === 0 ? "state: {}," : `state: { ${schemas.join(", ")} },`);
  // The only paths the endpoint accepts as bindings (decision 0320).
  line(w, `bindings: ${JSON.stringify(input.bound)},`);
  emitInit(w, input);
  emitGuard(w, input);
  emitTopics(w, input);
  // `refresh every 30s` (decision 0535): only components with the line have it, so others compile as before.
  const refresh = (input.file.server?.declarations ?? []).find((d) => d.kind === "Refresh");
  if (refresh !== undefined) line(w, `poll: ${String(refresh.seconds)},`);
  emitLoad(w, input);
  // A null prototype: only the declared actions are found, never `constructor` or `__proto__` (decision 0170).
  line(w, "actions: Object.assign(Object.create(null) as Record<string, $w.LiveAction>, {");
  w.indent += 1;
  for (const action of declarations(input.file, "Action")) emitAction(w, input, action);
  w.indent -= 1;
  line(w, "}),");
  emitRender(w, input);
  w.indent -= 1;
  line(w, "}))($t);");
  flush(w);
  return [...w.lines, ""];
}
