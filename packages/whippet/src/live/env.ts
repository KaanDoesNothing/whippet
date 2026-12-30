/**
 * Builds the {@link LiveEnv} one render or action runs with, and collects what it produces: errors from
 * `fail()` (first value per key) and events from `dispatch()`.
 */
import { redirect } from "../index";
import type { ResolvedContext } from "../session/types";
import { assertJson } from "./json";
import { isFailure, failure, type FieldErrors, type LiveEnv } from "./types";

/**
 * An event for the browser to fire on the component after the response arrives.
 *
 * @example
 * ```ts
 * const event: LiveEvent = { name: "saved", detail: { id: 3 } };
 * ```
 */
export interface LiveEvent {
  readonly name: string;
  readonly detail: unknown;
}

/**
 * One run of a live component: its env, and the errors, events and loads it collected.
 *
 * @example
 * ```ts
 * const run = createRun(props, state, ctx);
 * run.setLoads(await live.load(run.env));
 * ```
 */
export interface LiveRun {
  readonly env: LiveEnv;
  /** Errors in a null-prototype record, so a key such as `__proto__` is just a key. */
  readonly errors: Record<string, string>;
  readonly events: LiveEvent[];
  setLoads(loads: Record<string, unknown>): void;
  /** Records the errors of a {@link Failure} an action returned without calling `env.fail`. */
  recordResult(result: unknown): void;
}

const EVENT_NAME = /^[A-Za-z][\w:.-]*$/;

/**
 * Creates the env of one run. `state` is used as is: actions assign through it.
 *
 * @example
 * ```ts
 * const run = createRun({ title: "Todos" }, { draft: "" }, ctx);
 * ```
 */
export function createRun(
  props: Readonly<Record<string, unknown>>,
  state: Record<string, unknown>,
  ctx: ResolvedContext,
): LiveRun {
  const errors = Object.create(null) as Record<string, string>; // Object.create is typed `any`; it is a record.
  const events: LiveEvent[] = [];
  let loads: Readonly<Record<string, unknown>> = Object.freeze({});
  const record = (more: FieldErrors): void => {
    for (const [key, message] of Object.entries(more)) {
      if (!Object.hasOwn(errors, key)) errors[key] = message;
    }
  };
  const env: LiveEnv = {
    props,
    state,
    get loads() {
      return loads;
    },
    errors,
    ctx,
    fail(more) {
      record(more);
      return failure(more);
    },
    dispatch(name, detail = null) {
      if (!EVENT_NAME.test(name)) {
        throw new TypeError(`dispatch(${JSON.stringify(name)}): an event name starts with a letter, such as "saved".`);
      }
      assertJson(detail, `dispatch(${JSON.stringify(name)}) detail`);
      events.push({ name, detail });
    },
    redirect(url) {
      throw redirect(url);
    },
  };
  return {
    env,
    errors,
    events,
    setLoads(next) {
      loads = Object.freeze({ ...next });
    },
    recordResult(result) {
      if (isFailure(result)) record(result.errors);
    },
  };
}
