/**
 * The runtime's side of the app helpers (decision 0530), kept to one event so the runtime every live page loads
 * barely grows: the helpers (polling, offline queue and indicator, Undo, load more, drafts) live in a script of
 * their own, which `@whippetHead` links only on pages whose HTML uses one.
 *
 * Before every action call is sent, and after a call failed because the server could not be reached, the runtime
 * fires {@link HOLD} on `document`. The helpers script may set `wait` to a promise:
 * the runtime waits for it, then sends the call (`true`) or drops it (`false`). Without the script nobody sets
 * `wait`, and the call behaves as if it had no such modifier.
 */

/**
 * Fired on `document` with a {@link CallHold} as `detail`.
 *
 * @example
 * ```ts
 * document.addEventListener(HOLD, (event) => {
 *   const hold = (event as CustomEvent<CallHold>).detail;
 *   if (!hold.offline && hold.modifiers.includes("undo")) hold.wait = offerUndo(hold);
 * });
 * ```
 */
export const HOLD = "whippet:hold";

/**
 * One call the helpers may hold: before it is sent, or (`offline`) after the server could not be reached.
 *
 * @example
 * ```ts
 * const hold: CallHold = { offline: false, args: [3], modifiers: ["undo"] };
 * ```
 */
export interface CallHold {
  readonly offline: boolean;
  /** The call's arguments: the same array each time one call is held again. */
  readonly args: readonly unknown[];
  /** The handler's modifiers, as the compiler wrote them (`["undo.8s", "queue"]`). */
  readonly modifiers: readonly string[];
  /** Set by a helper: resolves `true` to send (or send again), `false` to drop the call. */
  wait?: Promise<boolean>;
}
