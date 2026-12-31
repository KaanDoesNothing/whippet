/**
 * `whippet-lang/client`: shared client stores (decision 0009). A store is named JSON data declared once in a
 * TypeScript module and used by components through a `store name` line in `@client`. This module is safe in the
 * browser and on the server: it only describes the store. The browser runtime creates one reactive instance per
 * page from the description (decision 0272). It also exports `defineTransition` and the transitions' option types
 * (decision 0350), which are data in the same way.
 */
import type { ColorModeState } from "./color-mode";
import { STORE, type StoreInfo, type StorePersistence } from "./store-info";

// The runtime reads stores through `./store-info` alone (decision 0611); these stay public here.
export { storeInfo, type StoreInfo, type StorePersistence } from "./store-info";

/**
 * Options of {@link store}.
 *
 * @example
 * ```ts
 * const options: StoreOptions = { persist: "session" };
 * ```
 */
export interface StoreOptions {
  /** Saves the value and restores it on the next page load. Without it, every page starts from `initial`. */
  readonly persist?: StorePersistence;
}

/**
 * A store: its initial value, read-only (the server renders with it and must never change it between requests),
 * plus the description the runtime reads. Handlers in the browser assign to the page's own reactive instance.
 *
 * @example
 * ```ts
 * const cart: Store<{ count: number }> = store("cart", { count: 0 });
 * ```
 */
export type Store<T extends object> = T & { readonly [STORE]: StoreInfo };

const NAME = /^[A-Za-z][\w-]*$/;

/** Plain JSON data only: no dates, maps, class instances, functions, `undefined` or non-finite numbers. */
function isJson(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJson);
  if (typeof value !== "object") return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return (proto === Object.prototype || proto === null) && Object.values(value).every(isJson);
}

function deepFreeze(value: unknown): void {
  if (typeof value !== "object" || value === null) return;
  Object.freeze(value);
  for (const item of Object.values(value)) deepFreeze(item);
}

/**
 * Declares a shared store. `initial` must be a JSON object (no functions, dates or classes): it is copied, and
 * the copy is frozen, because the module is shared by every request on the server.
 *
 * @example
 * ```ts
 * // app/stores/cart.ts
 * import { store } from "whippet-lang/client";
 *
 * export const cart = store("cart", { items: [] as { id: number; name: string }[] }, { persist: "session" });
 * ```
 */
export function store<T extends object>(name: string, initial: T, options: StoreOptions = {}): Store<T> {
  if (!NAME.test(name)) {
    throw new TypeError(`Store name ${JSON.stringify(name)} must start with a letter and use letters, digits, - or _.`);
  }
  if (Array.isArray(initial) || !isJson(initial)) {
    throw new TypeError(`Store ${JSON.stringify(name)} needs a JSON object as its initial value.`);
  }
  return describe<T>(initial, { name, json: JSON.stringify(initial), persist: options.persist ?? null });
}

/** A frozen JSON copy of `initial` carrying `info`. */
function describe<T extends object>(initial: T, info: StoreInfo): Store<T> {
  const copy: unknown = JSON.parse(info.json);
  Object.defineProperty(copy, STORE, { value: info });
  deepFreeze(copy);
  // `copy` is the JSON round trip of `initial`, checked by the caller to be plain JSON, with the description added.
  return copy as Store<T>;
}

/**
 * The page's color mode (decision 0465), for `@client` code: name it on a `store colorMode` line, read
 * `colorMode.value` (`"light"` or `"dark"`) and assign `colorMode.preference` (`"system"`, `"light"` or `"dark"`)
 * in a handler. Needs the `colorMode` option. The server renders with `{ preference: "system", value: "light" }`;
 * the browser fills in the real values when the page loads. Its name cannot clash with a `store()` name.
 *
 * @example
 * ```whip
 * @import { colorMode } from "whippet-lang/client"
 *
 * @client
 *   store colorMode
 *
 * button(type="button" aria-pressed={colorMode.value === "dark"} on:click={colorMode.preference = colorMode.value === "dark" ? "light" : "dark"}) Dark theme
 * ```
 */
export const colorMode = describe<ColorModeState>(
  { preference: "system", value: "light" },
  { name: "whippet:color-mode", json: '{"preference":"system","value":"light"}', persist: null, kind: "color-mode" },
);

/**
 * The current time for browser code (decision 0512): name it on a `store clock` line and pass `clock.now` to
 * `relativeTime` from `whippet-lang/format`, and the text updates every second while the page is visible. `now` is
 * `null` on the server, which `relativeTime` reads as the moment of the render.
 *
 * @example
 * ```whip
 * @import { clock } from "whippet-lang/client"
 * @import { relativeTime } from "whippet-lang/format"
 *
 * @client
 *   store clock
 *
 * time(datetime={post.created}) {relativeTime(post.created, { now: clock.now })}
 * ```
 */
export const clock = describe<{ now: number | null }>(
  { now: null },
  { name: "whippet:clock", json: '{"now":null}', persist: null, kind: "clock" },
);

// Toasts, confirm, clipboard, share and keyboard shortcuts for browser code (decisions 0513 to 0516).
export { toast, type ToastOptions, type ToastTone } from "./toast/toast";
export { confirm, type ConfirmOptions } from "./confirm/confirm";
export {
  copy,
  share,
  type CopyOptions,
  type ShareData,
  type ShareOptions,
  type ShareResult,
} from "./clipboard/clipboard";
export { shortcut, type ShortcutOptions } from "./shortcuts/shortcut";

// Color mode helpers for scripts (decision 0465).
export {
  currentColorMode,
  setColorMode,
  toggleColorMode,
  type ColorModePreference,
  type ColorModeState,
  type ColorModeValue,
} from "./color-mode";

// Custom transitions and the built-ins' option types are part of `whippet-lang/client` too (decision 0350).
export {
  defineTransition,
  type CommonTransitionOptions,
  type FlipOptions,
  type Transition,
  type TransitionDefinition,
  type TransitionLength,
  type TransitionOptions,
} from "./transition";

// The public runtime config, read from the page (decision 0416).
export { publicConfig } from "./config";
// The types of `fetch` lines (decision 0500), for `whippet check` and for code that passes results around.
export type { FetchError, FetchOptions } from "./fetch-shared";
export type { FetchResult } from "./fetch";
