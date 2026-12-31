/**
 * The contract between a compiled live component (`@server`) and the server that runs it (decision 0170).
 *
 * The compiler writes a {@link LiveDefinition} into the component's `live` field; the server decides what runs
 * when: guard, init, loads and render on the first render, and on every action the checks of the brief, the
 * guard, the action, the loads and the render.
 */
import type { TSchema } from "elysia";
import type { ResolvedContext } from "../session/types";

const FAILURE: unique symbol = Symbol.for("whippet.fail");

/**
 * Errors per key, as passed to `fail()` and shown as `errors.key` in the template.
 *
 * @example
 * ```ts
 * const errors: FieldErrors = { draft: "Enter a task." };
 * ```
 */
export type FieldErrors = Readonly<Record<string, string>>;

/**
 * What `fail(errors)` returns, and an action returns to say it failed. Recognised by a `Symbol.for` brand, so a
 * second copy of the package still recognises it.
 *
 * @example
 * ```ts
 * const failure: Failure = env.fail({ draft: "Enter a task." });
 * isFailure(failure); // true
 * ```
 */
export interface Failure {
  readonly [FAILURE]: true;
  readonly errors: FieldErrors;
}

/**
 * Creates a {@link Failure}. The server's `env.fail` also records the errors; this only builds the value.
 *
 * @example
 * ```ts
 * return failure({ draft: "Enter a task." });
 * ```
 */
export function failure(errors: FieldErrors): Failure {
  return Object.freeze({ [FAILURE]: true as const, errors: Object.freeze({ ...errors }) });
}

/**
 * Whether a value is a {@link Failure}.
 *
 * @example
 * ```ts
 * if (isFailure(await action.run(env, args))) status = "failed";
 * ```
 */
export function isFailure(value: unknown): value is Failure {
  return typeof value === "object" && value !== null && FAILURE in value;
}

/**
 * What every part of a compiled live component receives. `state` is the only mutable part: actions assign
 * through it, and the server signs what it holds afterwards.
 *
 * @example
 * ```ts
 * async run(env, [title]) {
 *   if (typeof title !== "string" || title.trim() === "") return env.fail({ draft: "Enter a task." });
 *   env.state["draft"] = "";
 * }
 * ```
 */
export interface LiveEnv {
  /** The props of the first render, as signed in the snapshot (JSON values only). */
  readonly props: Readonly<Record<string, unknown>>;
  /** Current state. Actions assign through it; the server validates and signs it afterwards. */
  readonly state: Record<string, unknown>;
  /** What the `load` lines returned for this render; empty before the loads have run. */
  readonly loads: Readonly<Record<string, unknown>>;
  /** Errors from `fail()` in this action, first value per key; empty outside a failed action. */
  readonly errors: FieldErrors;
  /** The resolved request context (`ctx` in `@server`). */
  readonly ctx: ResolvedContext;
  /** Records errors (the first value per key wins) and returns the value an action returns to fail. */
  fail(errors: FieldErrors): Failure;
  /** Fires a DOM event named `event` on the component in the browser after the response arrives. */
  dispatch(event: string, detail?: unknown): void;
  /** Stops and navigates: a 303 on a first render, an instruction to the browser during an action. */
  redirect(url: string): never;
}

/**
 * One declared action: a `t` schema per parameter, checked by the server before `run` is called.
 *
 * @example
 * ```ts
 * const remove: LiveAction = { params: [t.Number()], run: async (env, [id]) => deleteTodo(id) };
 * ```
 */
export interface LiveAction {
  readonly params: readonly TSchema[];
  run(env: LiveEnv, args: unknown[]): Promise<unknown>;
}

/**
 * The `live` field of a compiled component with `@server` (decision 0170).
 *
 * @example
 * ```ts
 * const live: LiveDefinition = {
 *   state: { count: t.Number() },
 *   bindings: [],
 *   init: async () => ({ count: 0 }),
 *   guard: async () => {},
 *   load: async () => ({}),
 *   actions: Object.assign(Object.create(null), {
 *     add: { params: [], run: async (env) => { env.state["count"] = Number(env.state["count"]) + 1; } },
 *   }),
 *   render: async (env) => `<button>${String(env.state["count"])}</button>`,
 * };
 * ```
 */
export interface LiveDefinition {
  /** State names with their `t` schema, or null for plain-typed state that only the server may change. */
  readonly state: Readonly<Record<string, TSchema | null>>;
  /**
   * The dotted paths the template binds with `bind:` (`["q", "form.name"]`): the only bindings the endpoint
   * accepts, so a property of a schema-backed object that no field binds, such as `form.id`, stays the server's
   * (decision 0320).
   */
  readonly bindings: readonly string[];
  /** Initial state from props and ctx, run once on first render. */
  init(env: LiveEnv): Promise<Record<string, unknown>>;
  /** Every `guard` line in order. Throws (redirect, Forbidden, any error) to stop. */
  guard(env: LiveEnv): Promise<void>;
  /** Every `load` line in order, after the action, before each render. */
  load(env: LiveEnv): Promise<Record<string, unknown>>;
  /**
   * The topics of every `listen` line, after the guard of each render (decision 0420). Only components with a
   * `listen` line have it; the server signs the topics into the root's `data-w-listen` token.
   */
  readonly topics?: (env: LiveEnv) => Promise<readonly unknown[]>;
  /**
   * Seconds between refreshes from the browser, from `refresh every 30s` (decision 0535). Only components with
   * the line have it; the root carries it as `data-w-poll`.
   */
  readonly poll?: number;
  /** Declared actions only, in a null-prototype record. Params are `t` schemas, checked by the server. */
  readonly actions: Readonly<Record<string, LiveAction>>;
  /** Renders the component body with the current state, loads and errors. */
  render(env: LiveEnv): Promise<string>;
}
