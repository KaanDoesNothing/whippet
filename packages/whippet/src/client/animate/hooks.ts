/**
 * The runtime's side of animations (decision 0352): the few places that show, hide, insert or remove elements
 * ask the page's animator, when it has one. The animator itself (`./index.ts`) is not part of the runtime: a
 * component with a transition brings it in its client module, so pages that never animate do not download it.
 *
 * This file is bundled into the runtime; `./index.ts` only imports its types, so the runtime and the page's
 * bundle never hold two copies of any state.
 */

/** What the animator may ask the runtime: the value of a compiled function, for options that use client state. */
export interface AnimatorHost {
  /** Runs function `index` of the client module that owns `element`, as for any binding of that element. */
  evaluate(element: Element, index: number): unknown;
}

/**
 * Plays transitions for the runtime. Every method is safe to call for elements without a transition: it then
 * reports that it did nothing, and the runtime changes the element at once, as without animations.
 *
 * @example
 * ```ts
 * const animated = animator()?.morphing(root);
 * morph(root, next, { removing: (node) => animated?.removing(node) ?? true });
 * animated?.after();
 * ```
 */
export interface Animator {
  /** Called once, when the first client module that has the animator registers. */
  start(host: AnimatorHost): void;
  /**
   * `show` changed (or was applied again). Returns `true` when it took over: it calls `toggle` itself, at once to
   * show and after the leave animation to hide. Returns `false` for an element it leaves to the runtime.
   */
  show(element: Element, shown: boolean, toggle: (element: Element, shown: boolean) => void): boolean;
  /** Plays `element`'s leave animation, then calls `done`. Returns `false`, without calling `done`, when it has none. */
  leave(element: Element, done: () => void): boolean;
  /**
   * A live update is about to morph `root`. Returns the morph's `removing` hook, which keeps an element with a
   * leave transition in place until it played, and the function to call right after the morph, which plays the
   * enter, server `show` and `animate:flip` animations of what changed (decision 0362).
   */
  morphing(root: Element): MorphAnimations;
  /** The classes a class-based transition added to `element`, which a morph must keep. */
  classes(element: Element): readonly string[];
}

/** What {@link Animator.morphing} returns for one live update. */
export interface MorphAnimations {
  /** Before the morph removes `node`: `false` when its leave plays first (the animator removes it after). */
  readonly removing: (node: Node) => boolean;
  /** Right after the morph. */
  readonly after: () => void;
}

let current: Animator | null = null;

function isAnimator(value: unknown): value is Animator {
  if (typeof value !== "object" || value === null) return false;
  return ["start", "show", "leave", "morphing", "classes"].every(
    (name) => typeof Reflect.get(value, name) === "function",
  );
}

/**
 * Takes the animator a client module brought, once: every module of the page brings the same one.
 *
 * @example
 * ```ts
 * useAnimator(module.animator, { evaluate });
 * ```
 */
export function useAnimator(candidate: unknown, host: AnimatorHost): void {
  if (current !== null || !isAnimator(candidate)) return;
  current = candidate;
  candidate.start(host);
}

/**
 * The page's animator, or `null` when no component on it animates.
 *
 * @example
 * ```ts
 * if (animator()?.show(element, shown, toggle) !== true) toggle(element, shown);
 * ```
 */
export function animator(): Animator | null {
  return current;
}
