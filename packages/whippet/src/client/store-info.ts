/**
 * The description of a store that the browser runtime reads (decisions 0009 and 0272). Kept apart from
 * `./store.ts`, which declares the built-in stores and re-exports the helpers at its top level: the runtime imports
 * only this file, so none of that reaches its bundle (decision 0611).
 */

/**
 * Where a store keeps its value between page loads: `sessionStorage` (this tab) or `localStorage`.
 *
 * @example
 * ```ts
 * const where: StorePersistence = "local"; // survives closing the tab
 * ```
 */
export type StorePersistence = "session" | "local";

/**
 * The description the runtime reads, behind a symbol so it never shows up as a field of the store.
 *
 * @example
 * ```ts
 * const info: StoreInfo = { name: "cart", json: '{"items":[]}', persist: "session" };
 * ```
 */
export interface StoreInfo {
  readonly name: string;
  /** The initial value as JSON, so every page instance starts from a fresh copy. */
  readonly json: string;
  readonly persist: StorePersistence | null;
  /**
   * Set on the built-in stores the runtime keeps in step with the page: `colorMode` (decision 0465) and `clock`
   * (decision 0512).
   */
  readonly kind?: "color-mode" | "clock";
}

/**
 * The key a store carries its {@link StoreInfo} under, shared by every copy of this module.
 *
 * @example
 * ```ts
 * Object.defineProperty(copy, STORE, { value: info });
 * ```
 */
export const STORE: unique symbol = Symbol.for("whippet.store");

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
  const kind: unknown = Reflect.get(info, "kind");
  return {
    name,
    json,
    persist: persist === "session" || persist === "local" ? persist : null,
    ...(kind === "color-mode" || kind === "clock" ? { kind } : {}),
  };
}
