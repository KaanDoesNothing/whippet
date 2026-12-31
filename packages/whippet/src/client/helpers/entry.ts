/**
 * The app helpers script (decision 0530): polling, the offline queue and indicator, Undo toasts, load more and
 * autosaved drafts. A file of its own, served at `<path>/helpers/<hash>.js` and linked by `@whippetHead` only on
 * pages whose HTML uses a helper, so the runtime every live page loads stays as it was. It holds calls through the
 * runtime's one `whippet:hold` event, and finds the elements that need it in the page, in every morph and after
 * every page swap.
 */
import { HOLD, type CallHold } from "../helpers-link";
import { NAVIGATED } from "../navigate/events";
import { watchDraft } from "./drafts";
import { watchLoadMore } from "./more";
import { watchOffline } from "./offline";
import { startPolling } from "./poll";
import { queueDelay, undoMs, whenOnline } from "./queue";
import { offerUndo } from "./undo";

/** The elements inside `container` (itself included) that match `selector`. */
function within(container: ParentNode, selector: string): Element[] {
  const found = [...container.querySelectorAll(selector)];
  if (container instanceof Element && container.matches(selector)) found.unshift(container);
  return found;
}

/**
 * Sets up every helper inside `container` that is not set up yet. Each helper remembers what it set up, so
 * calling this again after a morph only adds the new elements.
 *
 * @example
 * ```ts
 * scan(document);
 * ```
 */
export function scan(container: ParentNode): void {
  for (const root of within(container, "[data-whippet][data-w-poll]")) startPolling(root);
  for (const button of within(container, "[data-load-more]")) watchLoadMore(button);
  for (const form of within(container, "form[data-autosave]")) {
    if (form instanceof HTMLFormElement) watchDraft(form);
  }
  if (within(container, "[data-offline],[data-w-on*='\"queue']").length > 0) watchOffline();
}

/**
 * The element whose handler made the call being held: the runtime does not say, so the script remembers the
 * element of the last click or submit with a handler (a keyboard Enter on a button is a click too).
 */
let trigger: Element | null = null;

/** How many times each queued call was tried, by its arguments array (the runtime passes the same one again). */
const attempts = new WeakMap<object, number>();

/**
 * Holds a call for `.undo` before it is sent, and for `.queue` after the server could not be reached.
 *
 * @example
 * ```ts
 * document.addEventListener(HOLD, (event) => holdCall((event as CustomEvent<CallHold>).detail));
 * ```
 */
export function holdCall(hold: CallHold): void {
  if (!hold.offline) {
    const ms = undoMs(hold.modifiers);
    if (ms === null) return;
    const element = trigger?.isConnected === true ? trigger : null;
    const message = element?.getAttribute("data-undo") ?? "Done.";
    hold.wait = offerUndo({ message, ms, element });
  } else if (hold.modifiers.some((modifier) => modifier === "queue")) {
    const attempt = attempts.get(hold.args) ?? 0;
    attempts.set(hold.args, attempt + 1);
    hold.wait = whenOnline(queueDelay(attempt)).then(() => true);
  }
}

if (typeof document !== "undefined") {
  scan(document);
  const remember = (event: Event) => {
    const from = event instanceof SubmitEvent && event.submitter !== null ? event.submitter : event.target;
    trigger = from instanceof Element ? from.closest("[data-w-on]") : null;
  };
  // Capturing, so the element is known before the runtime's handler on the root runs.
  document.addEventListener("click", remember, true);
  document.addEventListener("submit", remember, true);
  document.addEventListener(HOLD, (event) => {
    if (event instanceof CustomEvent) holdCall(event.detail as CallHold); // The runtime sends a CallHold.
  });
  // A morph or a page swap (decision 0312) brings new elements; one look per task covers a whole morph.
  let looking = false;
  new MutationObserver(() => {
    if (looking) return;
    looking = true;
    queueMicrotask(() => {
      looking = false;
      scan(document);
    });
  }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener(NAVIGATED, () => {
    scan(document);
  });
}
