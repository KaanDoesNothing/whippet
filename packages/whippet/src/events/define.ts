/**
 * Events and listeners (decision 0576): `defineEvent(name, schema)` names something that happened, listeners in
 * `app/listeners` react to it, and `emit(event, payload)` runs them: inline ones before `emit` resolves, queued ones
 * as jobs on a worker.
 */
import type { Static, TSchema } from "elysia";
import type { DurationString } from "../session/duration";
import type { Backoff } from "../jobs/define";
import { payloadCheck } from "../jobs/define";

/**
 * A defined event. `Payload` is what `emit` takes and listeners receive.
 *
 * @example
 * ```ts
 * const registered: AppEvent<{ userId: number }> = defineEvent("user.registered", t.Object({ userId: t.Number() }));
 * ```
 */
export interface AppEvent<Payload = unknown> {
  readonly name: string;
  readonly schema: TSchema | undefined;
  /** Throws a `TypeError` naming the event when a payload does not match its schema. */
  readonly check: (payload: unknown) => void;
  /** Carries the payload type only; always `undefined`. */
  readonly payload?: Payload;
}

const NAME = /^[A-Za-z0-9][\w:.-]{0,99}$/;

/**
 * Names an event and the `t` schema of its payload. Returns a frozen descriptor to export and share between the
 * code that emits it and its listeners.
 *
 * @example
 * ```ts
 * // app/events.ts
 * import { t } from "elysia";
 * import { defineEvent } from "whippet-lang/events";
 *
 * export const userRegistered = defineEvent("user.registered", t.Object({ userId: t.Number(), email: t.String() }));
 * ```
 */
export function defineEvent<S extends TSchema>(name: string, schema?: S): AppEvent<Static<S>> {
  if (typeof name !== "string" || !NAME.test(name)) {
    throw new TypeError(
      `defineEvent(${JSON.stringify(name)}): the name must be letters, digits and ":._-", such as "user.registered".`,
    );
  }
  return Object.freeze({ name, schema, check: payloadCheck(schema, `event ${JSON.stringify(name)}`) });
}

/**
 * What a listener's handler receives next to the payload.
 *
 * @example
 * ```ts
 * const ctx: ListenerContext = { event: "user.registered" };
 * ```
 */
export interface ListenerContext {
  readonly event: string;
}

/**
 * Options of {@link defineListener}. `retries`, `backoff` and `timeout` apply to queued listeners, as for jobs.
 *
 * @example
 * ```ts
 * const options: ListenerOptions = { queued: true, retries: 5 };
 * ```
 */
export interface ListenerOptions {
  /** Run as a job on a worker instead of inside `emit`. Default `false`. */
  readonly queued?: boolean;
  readonly retries?: number;
  readonly backoff?: Backoff;
  readonly timeout?: number | DurationString;
  readonly queue?: string;
}

/**
 * A listener: an event, its handler and how it runs.
 *
 * @example
 * ```ts
 * const listener: Listener = defineListener(userRegistered, () => undefined);
 * ```
 */
export interface Listener<Payload = unknown> {
  readonly event: AppEvent<Payload>;
  readonly handler: (payload: Payload, ctx: ListenerContext) => unknown;
  readonly options: ListenerOptions;
}

/**
 * Declares a listener in `app/listeners/<name>.ts` (default export; an array declares several). It is registered
 * when the app starts; `emit` runs it.
 *
 * @example
 * ```ts
 * // app/listeners/send-welcome.ts
 * import { defineListener } from "whippet-lang/events";
 * import { enqueue } from "whippet-lang/jobs";
 * import { userRegistered } from "../events";
 * import welcome from "../jobs/welcome-email";
 *
 * export default defineListener(userRegistered, async ({ userId }) => {
 *   await enqueue(welcome, { userId });
 * });
 * ```
 */
export function defineListener<Payload>(
  event: AppEvent<Payload>,
  handler: (payload: Payload, ctx: ListenerContext) => unknown,
  options: ListenerOptions = {},
): Listener<Payload> {
  if (typeof handler !== "function") {
    throw new TypeError(`defineListener(${JSON.stringify(event.name)}): the handler must be a function.`);
  }
  return Object.freeze({ event, handler, options: Object.freeze({ ...options }) });
}
