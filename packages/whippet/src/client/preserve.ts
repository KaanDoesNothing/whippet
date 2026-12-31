/**
 * Counts what the visitor types (brief, "How a live update works"), so a live update can tell which fields were
 * edited after its request was sent. This part runs from the start, in the core runtime; saving and restoring
 * focus, selection, scroll positions and field values around a morph is the `view` chunk (`./view.ts`, decision
 * 0612), which gets {@link lastInput} passed in.
 */

let inputs = 0;

/**
 * The {@link inputCount} at each element's latest `input` or `change` event.
 *
 * @example
 * ```ts
 * const typed = (lastInput.get(input) ?? 0) > sentAt;
 * ```
 */
export const lastInput = new WeakMap<EventTarget, number>();

/**
 * Counts `input` and `change` events in `document`, so a live update can tell what was typed after its request
 * was sent. Called once when the runtime starts.
 *
 * @example
 * ```ts
 * trackInput(document);
 * const sentAt = inputCount();
 * ```
 */
export function trackInput(target: Document): void {
  const record = (event: Event) => {
    inputs += 1;
    if (event.target !== null) lastInput.set(event.target, inputs);
  };
  target.addEventListener("input", record, true);
  target.addEventListener("change", record, true);
}

/**
 * How many input events have happened so far; a request remembers this when it is sent.
 *
 * @example
 * ```ts
 * const sentAt = inputCount();
 * ```
 */
export function inputCount(): number {
  return inputs;
}
