/**
 * `whippet-lang/events` (decision 0576): `defineEvent` names something that happened, listeners in
 * `app/listeners` react to it, and `emit` runs them, inline or as jobs.
 *
 * @example
 * ```ts
 * import { emit } from "whippet-lang/events";
 * import { userRegistered } from "../events";
 *
 * await emit(userRegistered, { userId: 42, email: "ada@example.com" });
 * ```
 */
export {
  defineEvent,
  defineListener,
  type AppEvent,
  type Listener,
  type ListenerContext,
  type ListenerOptions,
} from "./define";
export { addListener, emit, listenersOf } from "./listeners";
