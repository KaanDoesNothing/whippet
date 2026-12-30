/**
 * Class-based transitions, `transition:css="toast"` (decision 0353), with Vue's class names: entering adds
 * `toast-enter-from` and `toast-enter-active`, then swaps `-from` for `toast-enter-to` once the browser computed the
 * starting style, and removes the classes when the CSS transition or animation ended; leaving does the same with
 * `leave`. The end is the element's own `transitionend` or `animationend` of its longest transition, or a timer for
 * that duration when no event comes (a property that did not change fires none).
 */

/** The clock and timers the ending uses; the browser's in the page, fake ones in tests. */
export interface Clock {
  now(): number;
  set(callback: () => void, ms: number): number;
  clear(id: number): void;
}

const browserClock: Clock = {
  now: () => performance.now(),
  set: (callback, ms) => window.setTimeout(callback, ms),
  clear: (id) => {
    window.clearTimeout(id);
  },
};

/** One CSS time (`0.3s`, `200ms`) in milliseconds; anything else is 0. */
function time(text: string): number {
  const match = /^\s*(-?[\d.]+)(m?s)\s*$/.exec(text);
  if (match === null) return 0;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return 0;
  return match[2] === "ms" ? value : value * 1000;
}

/**
 * The longest `delay + duration` of comma-separated CSS time lists, in milliseconds. Lists of different lengths
 * repeat the shorter one, as CSS does.
 *
 * @example
 * ```ts
 * longestTime("0.3s, 100ms", "0s"); // 300
 * longestTime("200ms", "50ms, 400ms"); // 600
 * ```
 */
export function longestTime(durations: string, delays: string): number {
  const d = durations.split(",").map(time);
  const w = delays.split(",").map(time);
  let longest = 0;
  for (let i = 0; i < Math.max(d.length, w.length); i++) {
    longest = Math.max(longest, (d[i % d.length] ?? 0) + (w[i % w.length] ?? 0));
  }
  return longest;
}

/** How much later than its duration a transition may end before the timer ends it, for a busy main thread. */
export const GRACE_MS = 50;

/**
 * Ends a class-based transition once, after `wait` milliseconds or at an end event that comes late enough to be
 * the longest one's. Returns what the element's end events and a cancellation call.
 *
 * @example
 * ```ts
 * const ending = createEnding(300, done);
 * element.addEventListener("transitionend", ending.event);
 * ```
 */
export function createEnding(
  wait: number,
  done: () => void,
  clock: Clock = browserClock,
): { readonly event: () => void; readonly cancel: () => void } {
  const started = clock.now();
  let over = false;
  const end = () => {
    if (over) return;
    over = true;
    clock.clear(timer);
    done();
  };
  const timer = clock.set(end, wait + GRACE_MS);
  return {
    // A shorter property's end comes first; only the longest one's ends the transition.
    event: () => {
      if (clock.now() - started >= wait - GRACE_MS) end();
    },
    cancel: () => {
      over = true;
      clock.clear(timer);
    },
  };
}

/** The classes in use, by element, which a morph must not remove (decision 0353). */
const active = new WeakMap<Element, readonly string[]>();

/**
 * The classes a class-based transition currently holds on `element`.
 *
 * @example
 * ```ts
 * activeClasses(toast); // ["toast-enter-active", "toast-enter-to"]
 * ```
 */
export function activeClasses(element: Element): readonly string[] {
  return active.get(element) ?? [];
}

function use(element: Element, add: readonly string[], remove: readonly string[]): void {
  element.classList.remove(...remove);
  element.classList.add(...add);
  active.set(element, add);
}

/**
 * Runs `prefix`'s classes for `direction` on `element` and calls `done` when the CSS ended. Returns a function
 * that stops it at once and removes the classes, for a transition replaced before it ended.
 *
 * @example
 * ```ts
 * const stop = runClasses(toast, "toast", "enter", () => {});
 * ```
 */
export function runClasses(
  element: Element,
  prefix: string,
  direction: "enter" | "leave",
  done: () => void,
): () => void {
  const from = `${prefix}-${direction}-from`;
  const run = `${prefix}-${direction}-active`;
  const to = `${prefix}-${direction}-to`;
  use(element, [from, run], []);
  // Reading the layout makes the browser compute the starting style, so swapping the classes starts the CSS.
  element.getBoundingClientRect();
  use(element, [run, to], [from]);
  const style = getComputedStyle(element);
  const wait = Math.max(
    longestTime(style.transitionDuration, style.transitionDelay),
    longestTime(style.animationDuration, style.animationDelay),
  );
  const clean = () => {
    element.removeEventListener("transitionend", onEnd);
    element.removeEventListener("animationend", onEnd);
    element.classList.remove(from, run, to);
    active.delete(element);
  };
  const ending = createEnding(wait, () => {
    clean();
    done();
  });
  // Events of elements inside bubble here too; only the element's own count.
  function onEnd(event: Event): void {
    if (event.target === element) ending.event();
  }
  element.addEventListener("transitionend", onEnd);
  element.addEventListener("animationend", onEnd);
  return () => {
    ending.cancel();
    clean();
  };
}
