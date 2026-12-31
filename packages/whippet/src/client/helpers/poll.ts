/**
 * Polling (decision 0535): a live root with `data-w-poll="<seconds>"`, written by a `refresh every 30s` line, is
 * refreshed through the same path as a push (the runtime's `whippet:refresh` event). The timer waits while the tab
 * is hidden or the browser is offline and refreshes once when it is back; failed refreshes double the wait.
 *
 * The runtime says nothing about how a refresh went: a successful one renews the root's signed snapshot
 * (`data-whippet`), and a refresh that renewed nothing within {@link ANSWER_MS} failed (the runtime gives up on a
 * request after 30 seconds).
 */
import { REFRESH } from "../push/events";

/** How long a refresh may take before it counts as failed. */
const ANSWER_MS = 35_000;

/** The longest wait after failures: ten intervals, but never less than one interval nor more than ten minutes. */
const MAX_MS = 600_000;

/**
 * Milliseconds until the next refresh after `failures` failed ones in a row.
 *
 * @example
 * ```ts
 * pollDelay(30, 0); // 30000
 * pollDelay(30, 2); // 120000
 * ```
 */
export function pollDelay(seconds: number, failures: number): number {
  const base = seconds * 1000;
  return Math.max(base, Math.min(base * 2 ** failures, base * 10, MAX_MS));
}

/**
 * The interval of a root's `data-w-poll`, or `null` when it is missing or not a positive number.
 *
 * @example
 * ```ts
 * pollSeconds(root); // 30
 * ```
 */
export function pollSeconds(root: Element): number | null {
  const seconds = Number(root.getAttribute("data-w-poll"));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

const polled = new WeakSet<Element>();

/** Whether the page can refresh now: visible and online. */
function canRefresh(): boolean {
  return !document.hidden && navigator.onLine;
}

/**
 * Starts polling one root, once. It stops by itself when the root leaves the page.
 *
 * @example
 * ```ts
 * for (const root of document.querySelectorAll("[data-w-poll]")) startPolling(root);
 * ```
 */
export function startPolling(root: Element): void {
  if (polled.has(root) || pollSeconds(root) === null) return;
  polled.add(root);
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let answer: ReturnType<typeof setTimeout> | undefined;
  /** Set when the timer fired while the page could not refresh; the refresh happens when it can. */
  let due = false;

  const stop = () => {
    clearTimeout(timer);
    clearTimeout(answer);
    renewed.disconnect();
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("online", resume);
  };
  const refresh = () => {
    due = false;
    clearTimeout(answer);
    answer = setTimeout(() => {
      failures += 1;
      arm();
    }, ANSWER_MS);
    root.dispatchEvent(new Event(REFRESH));
  };
  const arm = () => {
    clearTimeout(timer);
    const seconds = pollSeconds(root);
    if (seconds === null) return;
    timer = setTimeout(
      () => {
        if (!root.isConnected) stop();
        else if (canRefresh()) refresh();
        else due = true;
      },
      pollDelay(seconds, failures),
    );
  };
  function resume(): void {
    if (!root.isConnected) stop();
    else if (due && canRefresh()) refresh();
  }

  // Every answered request, a poll, a push or an action, renews the snapshot and starts the next interval.
  const renewed = new MutationObserver(() => {
    clearTimeout(answer);
    failures = 0;
    if (root.isConnected) arm();
    else stop();
  });
  renewed.observe(root, { attributes: true, attributeFilter: ["data-whippet"] });
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("online", resume);
  arm();
}
