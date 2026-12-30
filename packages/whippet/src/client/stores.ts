/**
 * The page's store instances (decisions 0009 and 0272): one reactive object per store name, shared by every
 * component that declares the store, kept outside the DOM so morphs never reset it, and saved to
 * `sessionStorage` or `localStorage` when the store asks for it.
 */
import { effect, reactive } from "./signals";
import { storeInfo, type StoreInfo } from "./store";

const instances = new Map<string, Record<string, unknown>>();

/** The storage key of a persisted store. */
const keyOf = (name: string) => `whippet:store:${name}`;

function storage(info: StoreInfo): Storage | null {
  try {
    return info.persist === "local" ? localStorage : info.persist === "session" ? sessionStorage : null;
  } catch {
    // Storage can be switched off (privacy settings, sandboxed frames); the store then lives for this page only.
    return null;
  }
}

function restore(info: StoreInfo, initial: Record<string, unknown>): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(storage(info)?.getItem(keyOf(info.name)) ?? "null");
    // Fields the saved value lacks (the store gained a field since) keep their initial value.
    if (typeof saved === "object" && saved !== null && !Array.isArray(saved)) return { ...initial, ...saved };
  } catch {
    // An unreadable saved value is dropped.
  }
  return initial;
}

/**
 * The page's instance of the store `handle` describes, created on first use, or `null` when `handle` is not a
 * store.
 *
 * @example
 * ```ts
 * const cart = useStore(module.stores.cart);
 * ```
 */
export function useStore(handle: unknown): Record<string, unknown> | null {
  const info = storeInfo(handle);
  if (info === null) return null;
  const known = instances.get(info.name);
  if (known !== undefined) return known;
  // The description holds a JSON object (checked by `store()`).
  const initial = JSON.parse(info.json) as Record<string, unknown>;
  const instance = reactive(restore(info, initial));
  instances.set(info.name, instance);
  const target = storage(info);
  if (target !== null) {
    let first = true;
    effect(() => {
      // Reading every field makes the effect run again after any change, however deep.
      const json = JSON.stringify(instance);
      if (first) {
        first = false;
        return;
      }
      try {
        target.setItem(keyOf(info.name), json);
      } catch {
        // Full or blocked storage: the value lives on for this page.
      }
    });
  }
  return instance;
}
