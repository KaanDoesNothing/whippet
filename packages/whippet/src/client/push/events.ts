/**
 * The events between the push script and the live runtime (decision 0424), which are separate files: the push
 * script fires {@link REFRESH} on a live root when the server published one of its topics, and the runtime
 * answers by refreshing that component.
 */

/**
 * Fired on a `data-whippet` root (not bubbling): load and render again through the action endpoint.
 *
 * @example
 * ```ts
 * root.dispatchEvent(new Event(REFRESH));
 * ```
 */
export const REFRESH = "whippet:refresh";

/**
 * Fired on a listening root, bubbling, for every `publish(topic, detail)` with a detail:
 * `event.detail` is `{ topic, detail }`.
 *
 * @example
 * ```ts
 * document.addEventListener(PUSH, (event) => console.log((event as CustomEvent).detail));
 * ```
 */
export const PUSH = "whippet:push";
