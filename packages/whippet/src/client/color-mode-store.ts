/**
 * The page's `colorMode` store instance (decision 0465): kept in step with `<html>`. Assigning
 * `colorMode.preference` in a handler switches the page; `setColorMode()` from a script and a change of the
 * system's preference update the store. A lazy chunk of the browser runtime (decision 0612): it takes the core's
 * `effect` as an argument, because a chunk imports nothing the core keeps state in.
 */
import { COLOR_MODE_EVENT, currentColorMode, resolveColorMode, setColorMode } from "./color-mode";
import type { effect as coreEffect } from "./signals";

/**
 * Connects a reactive `colorMode` instance to the page.
 *
 * @example
 * ```ts
 * bindColorMode(reactive({ preference: "system", value: "light" }), effect);
 * ```
 */
export function bindColorMode(instance: Record<string, unknown>, effect: typeof coreEffect): void {
  const sync = () => {
    const now = currentColorMode();
    if (instance.preference !== now.preference) instance.preference = now.preference;
    if (instance.value !== now.value) instance.value = now.value;
  };
  sync();
  document.addEventListener(COLOR_MODE_EVENT, sync);
  if (typeof matchMedia === "function") {
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      // Only a page that follows the system changes with it.
      if (currentColorMode().preference === "system") setColorMode("system");
    });
  }
  effect(() => {
    const preference = instance.preference;
    if (preference !== "system" && preference !== "light" && preference !== "dark") return;
    // A handler that assigned `value` alone means that mode.
    const value = instance.value;
    const wanted = preference === currentColorMode().preference && value !== resolveColorMode(preference);
    if (wanted && (value === "light" || value === "dark")) setColorMode(value);
    else if (preference !== currentColorMode().preference) setColorMode(preference);
  });
}
