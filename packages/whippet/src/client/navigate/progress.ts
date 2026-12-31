/**
 * The thin bar at the top of the viewport while a page loads (decision 0011), a chunk of the navigation script
 * (decision 0647) that `./busy.ts` loads when a navigation starts and shows after 150 ms. Styles are set through
 * the CSSOM, which a `style-src` policy without `'unsafe-inline'` allows; the colour comes from
 * `--whippet-progress-color`, so a site restyles it from its own stylesheet.
 */

/**
 * Shows the bar, which creeps towards 90 %, and returns the function that completes it and fades it out.
 *
 * @example
 * ```ts
 * const finish = showProgress();
 * await load();
 * finish();
 * ```
 */
export function showProgress(): () => void {
  const bar = document.createElement("div");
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
  document.documentElement.append(bar);
  let width = 0;
  const step = () => {
    // Each step covers a tenth of what is left, so the bar slows down and never reaches the end on its own.
    width += (90 - width) / 10;
    bar.style.width = `${width.toFixed(1)}%`;
  };
  step();
  const creep = setInterval(step, 200);
  return () => {
    clearInterval(creep);
    bar.style.width = "100%";
    bar.style.opacity = "0";
    setTimeout(() => {
      bar.remove();
    }, 250);
  };
}
