/**
 * The page's `clock` store instance (decision 0512): `now` is the time in milliseconds, set every second while
 * the page is visible, so `relativeTime(x, { now: clock.now })` in browser code updates. One timer per page, not
 * per component, and none while the tab is hidden. A lazy chunk of the browser runtime (decision 0612).
 */

/**
 * Starts the clock of a reactive `clock` instance.
 *
 * @example
 * ```ts
 * bindClock(reactive({ now: null }));
 * ```
 */
export function bindClock(instance: Record<string, unknown>): void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const tick = () => {
    instance.now = Date.now();
  };
  const run = () => {
    clearInterval(timer);
    timer = undefined;
    if (document.visibilityState === "hidden") return;
    tick();
    timer = setInterval(tick, 1000);
  };
  run();
  document.addEventListener("visibilitychange", run);
}
