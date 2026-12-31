/**
 * Page swaps through the View Transitions API (decisions 0012 and 0355): the browser cross-fades from the old page
 * to the new one, and elements marked `data-transition-name="hero"` on both pages morph into each other. Without
 * the API, or when the visitor asked for less motion, the swap happens at once, as before.
 *
 * The names are set through the CSSOM (`view-transition-name`), which a strict `style-src` allows, and removed
 * when the transition ends, so no page copy kept for back and forward carries them.
 *
 * A chunk of the navigation script (decision 0647), loaded only when the page on screen or the next one names
 * elements; without names the script calls `startViewTransition` itself for the plain cross-fade.
 */

const NAMED = "[data-transition-name]";

/** Gives each marked element its `view-transition-name`; a name used twice is skipped, as the API requires. */
function name(root: ParentNode, named: HTMLElement[]): void {
  const taken = new Set<string>();
  for (const element of root.querySelectorAll<HTMLElement>(NAMED)) {
    const value = element.getAttribute("data-transition-name") ?? "";
    if (!/^[A-Za-z_][\w-]*$/.test(value) || taken.has(value)) continue;
    taken.add(value);
    element.style.setProperty("view-transition-name", value);
    named.push(element);
  }
}

/**
 * Runs `update` (the swap) inside a view transition when the browser has them, and resolves once the page is
 * updated, not when the animation ends.
 *
 * @example
 * ```ts
 * await withViewTransition(() => swapBody(next));
 * ```
 */
export async function withViewTransition(update: () => void): Promise<void> {
  if (typeof document.startViewTransition !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    update();
    return;
  }
  const named: HTMLElement[] = [];
  name(document, named);
  const transition = document.startViewTransition(() => {
    for (const element of named.splice(0)) element.style.removeProperty("view-transition-name");
    update();
    name(document, named);
  });
  void transition.finished.then(() => {
    for (const element of named) element.style.removeProperty("view-transition-name");
  });
  await transition.updateCallbackDone;
}
