/**
 * Color mode in the browser (decisions 0464 and 0465): reads the settings the color mode script tag carries,
 * applies a mode to `<html>` and remembers the visitor's choice. The blocking script in the head does the same on
 * first paint; this module is for later changes, from `setColorMode()` in a script or the `colorMode` store in
 * `@client` code. It touches the DOM only when called, so importing it on the server is safe.
 */

/**
 * What the visitor chose: `"system"` follows the operating system's `prefers-color-scheme`.
 *
 * @example
 * ```ts
 * const preference: ColorModePreference = "system";
 * ```
 */
export type ColorModePreference = "system" | "light" | "dark";

/**
 * The mode in effect: a choice of `"light"` or `"dark"`, or what the system prefers.
 *
 * @example
 * ```ts
 * const value: ColorModeValue = "dark";
 * ```
 */
export type ColorModeValue = "light" | "dark";

/**
 * The state of the `colorMode` store: the visitor's `preference` and the `value` in effect.
 *
 * @example
 * ```ts
 * const state: ColorModeState = { preference: "system", value: "dark" };
 * ```
 */
export interface ColorModeState {
  preference: ColorModePreference;
  value: ColorModeValue;
}

/** The settings the server writes on the script tag (`data-w-color-mode` and friends). */
interface Settings {
  readonly key: string;
  readonly attribute: string;
  readonly fallback: ColorModePreference;
}

/** The event `setColorMode` dispatches on `document`, so every store instance and script hears of a change. */
export const COLOR_MODE_EVENT = "whippet:color-mode";

/** The attribute on `<html>` that holds the visitor's preference, written by the head script too. */
const PREFERENCE_ATTRIBUTE = "data-w-color-preference";

const isPreference = (value: unknown): value is ColorModePreference =>
  value === "system" || value === "light" || value === "dark";

function settings(): Settings | null {
  if (typeof document === "undefined") return null;
  const script = document.querySelector("script[data-w-color-mode]");
  if (script === null) return null;
  const fallback = script.getAttribute("data-w-color-default");
  return {
    key: script.getAttribute("data-w-color-key") ?? "whippet-color-mode",
    attribute: script.getAttribute("data-w-color-attribute") ?? "class",
    fallback: isPreference(fallback) ? fallback : "system",
  };
}

const systemDark = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;

/**
 * The mode a preference means right now.
 *
 * @example
 * ```ts
 * resolveColorMode("system"); // "dark" on a system that prefers dark
 * ```
 */
export function resolveColorMode(preference: ColorModePreference): ColorModeValue {
  if (preference === "system") return systemDark() ? "dark" : "light";
  return preference;
}

/**
 * The visitor's preference and the mode in effect, as the head script set them; `"system"` and `"light"` outside
 * a browser or without the `colorMode` option.
 *
 * @example
 * ```ts
 * currentColorMode(); // { preference: "system", value: "dark" }
 * ```
 */
export function currentColorMode(): ColorModeState {
  if (typeof document === "undefined") return { preference: "system", value: "light" };
  const saved = document.documentElement.getAttribute(PREFERENCE_ATTRIBUTE);
  const preference = isPreference(saved) ? saved : (settings()?.fallback ?? "system");
  return { preference, value: resolveColorMode(preference) };
}

/** Writes `value` on `<html>` as the settings say: a `light` or `dark` class, or an attribute. */
function apply(html: HTMLElement, found: Settings, preference: ColorModePreference, value: ColorModeValue): void {
  if (found.attribute === "class") {
    html.classList.remove(value === "dark" ? "light" : "dark");
    html.classList.add(value);
  } else {
    html.setAttribute(found.attribute, value);
  }
  html.style.colorScheme = value;
  html.setAttribute(PREFERENCE_ATTRIBUTE, preference);
  // Plain `data-color-toggle` buttons show the new state too, as the head script keeps them (decision 0925).
  for (const toggle of document.querySelectorAll("[data-color-toggle]")) {
    const mode = toggle.getAttribute("data-color-toggle");
    toggle.setAttribute("aria-pressed", String(isPreference(mode) ? mode === preference : value === "dark"));
  }
}

/**
 * Switches the page to `preference`, remembers it in `localStorage` and tells every `colorMode` store. Does
 * nothing on the server or on a page without the `colorMode` option.
 *
 * @example
 * ```ts
 * import { setColorMode } from "whippet-lang/client";
 * document.querySelector("#dark")?.addEventListener("click", () => setColorMode("dark"));
 * ```
 */
export function setColorMode(preference: ColorModePreference): void {
  const found = settings();
  if (found === null || !isPreference(preference)) return;
  const value = resolveColorMode(preference);
  apply(document.documentElement, found, preference, value);
  try {
    localStorage.setItem(found.key, preference);
  } catch {
    // Storage switched off: the choice lasts for this page only.
  }
  document.dispatchEvent(new CustomEvent(COLOR_MODE_EVENT, { detail: { preference, value } }));
}

/**
 * Switches between light and dark (leaving `"system"`) and returns the new mode.
 *
 * @example
 * ```ts
 * import { toggleColorMode } from "whippet-lang/client";
 * button.addEventListener("click", () => button.setAttribute("aria-pressed", String(toggleColorMode() === "dark")));
 * ```
 */
export function toggleColorMode(): ColorModeValue {
  const next = currentColorMode().value === "dark" ? "light" : "dark";
  setColorMode(next);
  return next;
}

/**
 * Puts the mode back on `<html>` after navigation copied the next page's `class` attribute, which the server
 * rendered without it (decision 0464).
 *
 * @example
 * ```ts
 * html.setAttribute("class", next.documentElement.getAttribute("class") ?? "");
 * reapplyColorMode();
 * ```
 */
export function reapplyColorMode(): void {
  const found = settings();
  if (found === null) return;
  const { preference, value } = currentColorMode();
  apply(document.documentElement, found, preference, value);
}
