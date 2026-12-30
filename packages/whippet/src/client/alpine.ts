/**
 * The only module of the browser runtime that imports Alpine (decision 0190). Everything else calls these three
 * functions, so milestone 9 can replace Alpine here without touching the rest.
 *
 * `Alpine.start()` is never called: Alpine does not scan the page, read `x-` attributes or evaluate expressions,
 * and the page has no `window.Alpine`. The runtime uses Alpine's reactivity and the morph plugin only.
 */
import Alpine from "alpinejs";
import morphPlugin from "@alpinejs/morph";
import { animator } from "./animate/hooks";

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
 * Runs `callback` now, and again (in a microtask) after any reactive value it read changes. Returns a function
 * that runs it again at once, and with {@link release} stops it.
 *
 * @example
 * ```ts
 * const run = effect(() => button.toggleAttribute("disabled", pending.count > 0));
 * run(); // after the DOM changed under it
 * ```
 */
export function effect(callback: () => void): () => void {
  return Alpine.effect(callback);
}

/**
 * Stops an effect for good, for a component that left the page.
 *
 * @example
 * ```ts
 * release(run);
 * ```
 */
export function release(run: () => void): void {
  Alpine.release(run);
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
  Alpine.morph(from, to, {
    key: (element) => element.getAttribute("data-w-key") ?? element.getAttribute("id"),
    // An open dialog stays open: the server's HTML never has `open`, and removing it would break a modal.
    updating: (element, next) => {
      if (!(element instanceof Element) || !(next instanceof Element)) return;
      if (element instanceof HTMLDialogElement && element.open) next.setAttribute("open", "");
      // A class-based transition in progress keeps its classes (decision 0353).
      const classes = animator()?.classes(element) ?? [];
      if (classes.length > 0) next.classList.add(...classes);
    },
  });
}
