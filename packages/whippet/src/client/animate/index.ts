/**
 * The animator (decisions 0012 and 0350 to 0354): enter and leave transitions with the Web Animations API or CSS
 * classes, and `animate:flip` for keyed lists. Client modules of components with a transition import it from
 * `whippet:animate` and hand it to the runtime, which calls it where elements are shown, hidden, inserted or
 * removed (`./hooks.ts`). Nothing here writes a `style` attribute or evaluates code, so a strict Content Security
 * Policy allows it.
 *
 * - A transition replaced before it ended is reversed from where it is when both directions are the same
 *   `transition:`, and stopped otherwise, so rapid toggles never stack up or leave stray elements.
 * - A leaving element removed by a live update goes back where it was (inert, hidden from assistive technology)
 *   until its animation ends; the next update removes it at once.
 * - `prefers-reduced-motion: reduce` makes every change instant, except built-ins with `reducedMotion: "keep"`.
 */
import { keyframesFor } from "./builtins";
import { activeClasses, runClasses } from "./css";
import type { Animator, AnimatorHost, MorphAnimations } from "./hooks";
import { DEFAULT_EASING, flipDuration, parseFlip, parseSpec, type Spec } from "./spec";

/** Elements with a transition for either direction. */
const ANY = "[data-w-transition],[data-w-in],[data-w-out]";

/** A transition running on an element. */
interface Playing {
  direction: "in" | "out";
  /** Called when a leave ends (not when it is stopped or reversed). */
  done: (() => void) | null;
  readonly animations: readonly Animation[];
  /** Plays the other way from where it is: both directions are one `transition:` with the Web Animations API. */
  readonly reversible: boolean;
  /** Stops it at once, without calling `done`. */
  readonly stop: () => void;
}

let host: AnimatorHost = { evaluate: () => undefined };
const playing = new WeakMap<Element, Playing>();
/** Whether `show` last showed the element; unknown until its first `show`. */
const shownState = new WeakMap<Element, boolean>();
/** Elements removed by a live update that stay until their leave animation ends, with the call that removes them. */
const leaving = new Map<Element, () => void>();
const flipping = new WeakMap<Element, Animation>();

function reduced(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Whether the element has a box: a hidden or closed element has nothing to animate. */
function rendered(element: Element): boolean {
  return element.getClientRects().length > 0;
}

function specFor(element: Element, direction: "in" | "out"): Spec | null {
  const text =
    element.getAttribute(direction === "in" ? "data-w-in" : "data-w-out") ?? element.getAttribute("data-w-transition");
  return parseSpec(text, (index) => host.evaluate(element, index));
}

/** Starts the Web Animations of `spec`; an easing the browser refuses falls back to the default. */
function animations(element: Element, spec: Exclude<Spec, { kind: "css" }>, direction: "in" | "out"): Animation[] {
  const keyframes =
    spec.kind === "use"
      ? spec.keyframes
      : keyframesFor(spec.name, spec.options, (property) => getComputedStyle(element).getPropertyValue(property));
  const timing: KeyframeAnimationOptions = {
    ...spec.timing,
    // `both` holds the hidden state during the delay and after a leave, until the element is hidden for real.
    fill: "both",
    direction: direction === "in" ? "normal" : "reverse",
  };
  const start = (options: KeyframeAnimationOptions): Animation[] => {
    const list = [element.animate(keyframes, options)];
    // A modal's backdrop fades with it.
    if (element instanceof HTMLDialogElement && element.matches(":modal")) {
      list.push(element.animate({ opacity: [0, 1] }, { ...options, pseudoElement: "::backdrop" }));
    }
    return list;
  };
  try {
    return start(timing);
  } catch {
    return start({ ...timing, easing: DEFAULT_EASING });
  }
}

/** Plays `direction` on `element`. Returns `false` when nothing plays, so the caller changes the element at once. */
function play(element: Element, direction: "in" | "out", done: (() => void) | null): boolean {
  const current = playing.get(element);
  if (current !== undefined) {
    if (current.direction === direction) {
      current.done = done;
      return true;
    }
    if (current.reversible) {
      for (const animation of current.animations) animation.reverse();
      current.direction = direction;
      current.done = done;
      return true;
    }
    current.stop();
  }
  const spec = specFor(element, direction);
  if (spec === null || !rendered(element) || (reduced() && (spec.kind === "css" || !spec.keep))) return false;
  const finish = (record: Playing) => {
    if (playing.get(element) !== record) return;
    playing.delete(element);
    const after = record.direction === "out" ? record.done : null;
    // Hidden or removed first, then the held keyframes go: nothing shows in between.
    after?.();
    for (const animation of record.animations) animation.cancel();
  };
  if (spec.kind === "css") {
    const record: Playing = {
      direction,
      done,
      animations: [],
      reversible: false,
      stop: () => {
        stopClasses();
        playing.delete(element);
      },
    };
    const stopClasses = runClasses(element, spec.prefix, direction === "in" ? "enter" : "leave", () => {
      finish(record);
    });
    playing.set(element, record);
    return true;
  }
  let list: Animation[];
  try {
    list = animations(element, spec, direction);
  } catch {
    return false;
  }
  const record: Playing = {
    direction,
    done,
    animations: list,
    reversible: !element.hasAttribute("data-w-in") && !element.hasAttribute("data-w-out"),
    stop: () => {
      playing.delete(element);
      for (const animation of list) animation.cancel();
    },
  };
  const first = list[0];
  if (first !== undefined) {
    first.onfinish = () => {
      finish(record);
    };
  }
  playing.set(element, record);
  return true;
}

/** Ends a leave of an element a live update removed: it leaves the page now. */
function removeNow(element: Element): void {
  const remove = leaving.get(element);
  leaving.delete(element);
  playing.get(element)?.stop();
  remove?.();
}

/** What a morph needs to know about an element with a transition, from before it ran. */
interface Before {
  readonly element: Element;
  readonly shown: boolean;
}

/**
 * The morph is about to remove `node`. A shown element with a leave transition stays where it is (a modal stays
 * modal, on top), inert and hidden from assistive technology, until its leave ends; then it goes. The morph tells
 * only the outermost removed node, so a transition inside a removed `@if` block does not play (decision 0353).
 */
function keepLeaving(node: Node, shown: ReadonlySet<Element>): boolean {
  if (!(node instanceof Element) || !shown.has(node) || specFor(node, "out") === null) return false;
  const remove = () => {
    leaving.delete(node);
    node.remove();
  };
  node.setAttribute("inert", "");
  node.setAttribute("aria-hidden", "true");
  node.setAttribute("data-w-leaving", "");
  if (!play(node, "out", remove)) {
    for (const name of ["inert", "aria-hidden", "data-w-leaving"]) node.removeAttribute(name);
    return false;
  }
  leaving.set(node, remove);
  return true;
}

/** After a morph: elements it added or unhid enter, and server `show` changes animate. */
function afterMorph(root: Element, before: readonly Before[]): void {
  const known = new Set<Element>();
  const entering: Element[] = [];
  for (const item of before) {
    const { element } = item;
    known.add(element);
    // Removed, or kept by `keepLeaving` while it leaves.
    if (!element.isConnected || leaving.has(element)) continue;
    // `show` with only server values: the morph changed `hidden` (client `show` goes through `show()` below).
    if (element.hasAttribute("data-w-show")) continue;
    const shown = !element.hasAttribute("hidden");
    if (item.shown && !shown) {
      element.removeAttribute("hidden");
      const hide = () => {
        element.setAttribute("hidden", "");
      };
      if (!play(element, "out", hide)) hide();
    } else if (!item.shown && shown) entering.push(element);
  }
  for (const element of root.querySelectorAll(ANY)) if (!known.has(element)) entering.push(element);
  // After the runtime's own work in this task: an inserted modal dialog is opened first, so it is shown.
  queueMicrotask(() => {
    for (const element of entering) {
      if (element.isConnected && !leaving.has(element)) play(element, "in", null);
    }
  });
}

/** `animate:flip`: each item that moved slides from where it was. */
function flip(moved: ReadonlyMap<Element, DOMRect>): void {
  if (reduced()) return;
  for (const [element, was] of moved) {
    if (!element.isConnected || leaving.has(element)) continue;
    const now = element.getBoundingClientRect();
    const dx = was.left - now.left;
    const dy = was.top - now.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    const options = parseFlip(element.getAttribute("data-w-flip"), (index) => host.evaluate(element, index));
    const animation = element.animate(
      [{ transform: `translate(${String(dx)}px, ${String(dy)}px)` }, { transform: "none" }],
      {
        duration: options.duration ?? flipDuration(Math.hypot(dx, dy)),
        delay: options.delay,
        easing: options.easing,
        // Added to the element's own transform and to a transition running on it.
        composite: "add",
      },
    );
    flipping.set(element, animation);
    animation.onfinish = () => {
      flipping.delete(element);
    };
  }
}

/**
 * The page's animator, which client modules of animated components hand to the runtime.
 *
 * @example
 * ```ts
 * // In a compiled client module:
 * import { animator } from "whippet:animate";
 * export default { animator, fns: [] };
 * ```
 */
export const animator: Animator = {
  start(next) {
    host = next;
  },
  show(element, shown, toggle) {
    if (!element.matches(ANY)) return false;
    const was = shownState.get(element);
    shownState.set(element, shown);
    // The first `show` only records the state: what the page loads with does not animate.
    if (was === undefined) return false;
    if (was === shown) {
      // Applied again (after a morph wrote the server's `hidden`): a leave keeps the element until it ends.
      toggle(element, shown || playing.get(element)?.direction === "out");
      return true;
    }
    if (shown) {
      toggle(element, true);
      play(element, "in", null);
    } else if (
      !play(element, "out", () => {
        toggle(element, false);
      })
    ) {
      toggle(element, false);
    }
    return true;
  },
  leave(element, done) {
    return play(element, "out", done);
  },
  morphing(root): MorphAnimations {
    for (const element of [...leaving.keys()]) if (root.contains(element)) removeNow(element);
    const before: Before[] = [...root.querySelectorAll(ANY)].map((element) => ({
      element,
      shown: !element.hasAttribute("hidden") && rendered(element),
    }));
    const shown = new Set(before.filter((item) => item.shown).map((item) => item.element));
    const moved = new Map<Element, DOMRect>();
    for (const element of root.querySelectorAll("[data-w-flip]")) {
      // Measured where it is on screen, mid-move included, before the move is stopped.
      moved.set(element, element.getBoundingClientRect());
      flipping.get(element)?.cancel();
    }
    return {
      removing: (node) => !keepLeaving(node, shown),
      after: () => {
        afterMorph(root, before);
        flip(moved);
      },
    };
  },
  classes: activeClasses,
};
