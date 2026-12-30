/**
 * The only module of the browser runtime that imports Alpine (decision 0190). Everything else calls these three
 * functions, so milestone 9 can replace Alpine here without touching the rest.
 *
 * `Alpine.start()` is never called: Alpine does not scan the page, read `x-` attributes or evaluate expressions,
 * and the page has no `window.Alpine`. The runtime uses Alpine's reactivity and the morph plugin only.
 */
import Alpine from "alpinejs";
import morphPlugin from "@alpinejs/morph";

Alpine.plugin(morphPlugin);

/**
 * A reactive copy of `value`: {@link effect} callbacks that read it run again when it changes.
 *
 * @example
 * ```ts
 * const pending = reactive({ count: 0 });
 * effect(() => console.log(pending.count));
 * pending.count += 1; // logs 1
 * ```
 */
export function reactive<T extends object>(value: T): T {
  return Alpine.reactive(value);
}

/**
 * Runs `callback` now, and again after any reactive value it read changes.
 *
 * @example
 * ```ts
 * effect(() => button.toggleAttribute("disabled", pending.count > 0));
 * ```
 */
export function effect(callback: () => void): void {
  Alpine.effect(callback);
}

/**
 * Patches `from` (attributes and children) to match `to`, reusing every element that still matches so focus,
 * selection and typed values survive. Elements with a `data-w-key` (from `@for ... key`) or an `id` are matched by
 * it, so a reordered list moves elements instead of rewriting them.
 *
 * @example
 * ```ts
 * morph(root, next);
 * ```
 */
export function morph(from: Element, to: Element): void {
  // Registered above; the plugin sets `Alpine.morph`, so this is only missing if the plugin changed shape.
  if (Alpine.morph === undefined) throw new Error("Whippet: the DOM patcher did not load.");
  Alpine.morph(from, to, { key: (element) => element.getAttribute("data-w-key") ?? element.getAttribute("id") });
}
