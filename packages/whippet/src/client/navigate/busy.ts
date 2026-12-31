/**
 * The page's busy state while a navigation loads (decision 0011): `<html aria-busy>` for the whole time and,
 * after 150 ms, the progress bar, so fast pages show nothing. The bar is a chunk (decision 0647), fetched when the
 * navigation starts, well before it can appear.
 */
import { chunks } from "./chunks";

/** How long a navigation runs before the bar appears. */
export const PROGRESS_DELAY_MS = 150;

/** Starts the bar's timer; the returned function finishes and removes it. */
export type ProgressDone = () => void;

/**
 * Starts tracking one navigation: after {@link PROGRESS_DELAY_MS} the bar appears, and the returned function
 * completes it. `<html aria-busy>` is set for the whole time.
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
  let finish: (() => void) | undefined;
  let done = false;
  // A bar that cannot load is not shown; `aria-busy` still says the page is loading.
  const bar = show ? chunks.progress().catch(() => null) : null;
  const timer = setTimeout(() => {
    void bar?.then((module) => {
      if (!done && module !== null) finish = module.showProgress();
    });
  }, PROGRESS_DELAY_MS);
  return () => {
    // A streamed page finishes its bar when its shell shows, before the navigation ends (decision 0775).
    if (done) return;
    done = true;
    clearTimeout(timer);
    html.removeAttribute("aria-busy");
    finish?.();
  };
}
