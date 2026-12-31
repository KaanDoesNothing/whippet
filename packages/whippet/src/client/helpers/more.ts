/**
 * Load more and infinite scroll (decision 0533). A button with `data-load-more` calls the live action that adds
 * the next page (`on:click={more()}`), so it works with the keyboard, without scrolling, and as the fallback
 * where `IntersectionObserver` is missing. While the button is visible, the helper clicks it when it scrolls into
 * view, unless it is disabled (`disabled={pending(more)}`), focused (a keyboard user presses Enter) or a load is
 * still running.
 *
 * The list is the element the attribute's value selects (`data-load-more="#results"`), or the button's previous
 * sibling. When it gains items, screen readers hear "More loaded: 10". Focus stays on the button; when the last
 * page removed the button, focus moves to the first new item instead of falling to the page.
 */
import { announce } from "./announce";
import { appLabels } from "./labels";

/** A load counts as finished after this long even when the list did not change (an empty page, an error). */
const LOAD_TIMEOUT_MS = 10_000;

const watched = new WeakSet<Element>();
let observer: IntersectionObserver | null = null;
/** Buttons whose load is running, until their list changes. */
const loading = new WeakSet<Element>();

/**
 * The list of a load-more button: the element its value selects, or its previous sibling.
 *
 * @example
 * ```ts
 * listOf(button); // <ul id="results">
 * ```
 */
export function listOf(button: Element): Element | null {
  const selector = button.getAttribute("data-load-more") ?? "";
  if (selector !== "") {
    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  }
  return button.previousElementSibling;
}

/** Whether the button may load now. */
function ready(button: Element): boolean {
  return (
    button.isConnected &&
    !loading.has(button) &&
    !button.hasAttribute("disabled") &&
    button.getAttribute("aria-disabled") !== "true"
  );
}

function intersections(): IntersectionObserver | null {
  if (observer !== null || typeof IntersectionObserver !== "function") return observer;
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        // A focused button belongs to a keyboard user, who loads with Enter; loading on focus would load twice.
        const { target } = entry;
        if (
          entry.isIntersecting &&
          ready(target) &&
          target instanceof HTMLElement &&
          target !== document.activeElement
        ) {
          target.click();
        }
      }
    },
    // A little before the button is reached, so the next page is usually there when the visitor gets to it.
    { rootMargin: "0px 0px 200px 0px" },
  );
  return observer;
}

/**
 * Starts the load-more behavior of one button, once.
 *
 * @example
 * ```ts
 * for (const button of document.querySelectorAll("[data-load-more]")) watchLoadMore(button);
 * ```
 */
export function watchLoadMore(button: Element): void {
  if (watched.has(button)) return;
  watched.add(button);
  const list = listOf(button);
  let before = list?.childElementCount ?? 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finished = () => {
    clearTimeout(timer);
    loading.delete(button);
    // Observing again reports the current intersection, so a short page that still shows the button loads on.
    observer?.unobserve(button);
    if (button.isConnected) observer?.observe(button);
  };
  // Capturing, so the load is marked before the runtime's handler on the root sees the click.
  button.addEventListener(
    "click",
    () => {
      if (!ready(button)) return;
      loading.add(button);
      before = list?.childElementCount ?? 0;
      timer = setTimeout(finished, LOAD_TIMEOUT_MS);
    },
    true,
  );
  if (list !== null) {
    new MutationObserver(() => {
      const count = list.childElementCount;
      const added = count - before;
      if (added <= 0 || !loading.has(button)) return;
      const focusedBefore = document.activeElement === button || document.activeElement === document.body;
      announce(`${button.getAttribute("data-loaded") ?? appLabels().loaded} ${String(added)}`);
      const first = list.children[before];
      before = count;
      finished();
      // The last page removes the button: focus goes to the first new item rather than to the page.
      if (!button.isConnected && focusedBefore && first instanceof HTMLElement) {
        if (!first.hasAttribute("tabindex")) first.setAttribute("tabindex", "-1");
        first.focus();
      }
    }).observe(list, { childList: true });
  }
  intersections()?.observe(button);
}
