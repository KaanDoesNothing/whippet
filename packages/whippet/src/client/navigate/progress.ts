/**
 * The thin bar at the top of the viewport while a page loads (decision 0011). It appears only after 150 ms, so
 * fast pages show nothing. Styles are set through the CSSOM, which a `style-src` policy without
 * `'unsafe-inline'` allows; the colour comes from `--whippet-progress-color`, so a site restyles it from its own
 * stylesheet.
 */

/** How long a navigation runs before the bar appears. */
export const PROGRESS_DELAY_MS = 150;

/** Starts the bar's timer; the returned function finishes and removes it. */
export type ProgressDone = () => void;

/**
 * Starts tracking one navigation: after {@link PROGRESS_DELAY_MS} the bar appears and creeps towards 90 %, and
 * the returned function completes it and fades it out. `<html aria-busy>` is set for the whole time.
 *
 * @example
 * ```ts
 * const done = startProgress(true);
 * await load();
 * done();
 * ```
 */
export function startProgress(show: boolean): ProgressDone {
  const html = document.documentElement;
  html.setAttribute("aria-busy", "true");
  let bar: HTMLElement | null = null;
  let width = 0;
  let creep: ReturnType<typeof setInterval> | undefined;
  const timer = show
    ? setTimeout(() => {
        bar = document.createElement("div");
        bar.setAttribute("data-whippet-progress", "");
        // Decorative: `aria-busy` on the page and the announced title tell assistive technology what happens.
        bar.setAttribute("aria-hidden", "true");
        Object.assign(bar.style, {
          position: "fixed",
          top: "0",
          left: "0",
          height: "3px",
          width: "0%",
          zIndex: "2147483647",
          pointerEvents: "none",
          transition: "width 200ms ease-out, opacity 200ms ease-out",
        });
        bar.style.setProperty("background", "var(--whippet-progress-color, #2563eb)");
        html.append(bar);
        const step = () => {
          // Each step covers a tenth of what is left, so the bar slows down and never reaches the end on its own.
          width += (90 - width) / 10;
          if (bar !== null) bar.style.width = `${width.toFixed(1)}%`;
        };
        step();
        creep = setInterval(step, 200);
      }, PROGRESS_DELAY_MS)
    : undefined;
  return () => {
    clearTimeout(timer);
    clearInterval(creep);
    html.removeAttribute("aria-busy");
    const shown = bar;
    if (shown === null) return;
    shown.style.width = "100%";
    shown.style.opacity = "0";
    setTimeout(() => {
      shown.remove();
    }, 250);
  };
}
