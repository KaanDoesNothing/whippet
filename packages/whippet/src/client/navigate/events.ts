/**
 * The events navigation fires on `document` (decision 0312). They are the whole contract between the navigation
 * script and the live runtime, which are separate files: the runtime connects the components of a new page when it
 * hears {@link NAVIGATED}, and releases those that left.
 */

/**
 * Fired on `document` before a navigation starts, cancelable: `preventDefault()` keeps the current page, and the
 * link or form then does nothing. `detail.url` is the page that would load.
 *
 * @example
 * ```ts
 * document.addEventListener(NAVIGATE, (event) => {
 *   if (hasUnsavedChanges() && !confirm("Leave?")) event.preventDefault();
 * });
 * ```
 */
export const NAVIGATE = "whippet:navigate";

/**
 * Fired on `document` after the new body is in place, the head updated and focus moved. `detail.url` is the URL
 * shown, after redirects.
 *
 * @example
 * ```ts
 * document.addEventListener(NAVIGATED, () => analytics.page());
 * ```
 */
export const NAVIGATED = "whippet:navigated";

/** The `detail` of {@link NAVIGATE} and {@link NAVIGATED}. */
export interface NavigationDetail {
  readonly url: string;
}
