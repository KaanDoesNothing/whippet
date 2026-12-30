/**
 * `whippet-lang/client`: shared client stores (decision 0009). A store is named JSON data declared once in a
 * TypeScript module and used by components through a `store name` line in `@client`. This module is safe in the
 * browser and on the server: it only describes the store. The browser runtime creates one reactive instance per
 * page from the description (decision 0272). It also exports `defineTransition` and the transitions' option types
 * (decision 0350), which are data in the same way.
 */

/** Where a store keeps its value between page loads: `sessionStorage` (this tab) or `localStorage`. */
export type StorePersistence = "session" | "local";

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

/** The description the runtime reads, behind a symbol so it never shows up as a field of the store. */
export interface StoreInfo {
  readonly name: string;
  /** The initial value as JSON, so every page instance starts from a fresh copy. */
  readonly json: string;
  readonly persist: StorePersistence | null;
}

const STORE: unique symbol = Symbol.for("whippet.store");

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
  const json = JSON.stringify(initial);
  const copy: unknown = JSON.parse(json);
  const info: StoreInfo = { name, json, persist: options.persist ?? null };
  Object.defineProperty(copy, STORE, { value: info });
  deepFreeze(copy);
  // `copy` is the JSON round trip of `initial`, checked above to be plain JSON, with the description added.
  return copy as Store<T>;
}

/**
 * The description of a store, or `null` for any other value. The browser runtime reads it.
 *
 * @example
 * ```ts
 * storeInfo(cart); // { name: "cart", json: '{"items":[]}', persist: "session" }
 * ```
 */
export function storeInfo(value: unknown): StoreInfo | null {
  if (typeof value !== "object" || value === null) return null;
  const info: unknown = Reflect.get(value, STORE);
  if (typeof info !== "object" || info === null) return null;
  const name: unknown = Reflect.get(info, "name");
  const json: unknown = Reflect.get(info, "json");
  const persist: unknown = Reflect.get(info, "persist");
  if (typeof name !== "string" || typeof json !== "string") return null;
  return { name, json, persist: persist === "session" || persist === "local" ? persist : null };
}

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
