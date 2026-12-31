/**
 * The offline indicator (decision 0536). While the browser is offline, elements with `data-offline` are shown
 * (their `hidden` removed) and hidden again when it is back. A page without such an element that queues actions
 * (`.queue`) gets a built-in message instead, in a `role="status"` region, so screen readers hear the change
 * without focus moving. The queue itself is in the runtime, which holds queued actions until the connection returns.
 */
import { appLabels } from "./labels";

let watching = false;
let builtIn: HTMLElement | null = null;

/** The built-in message, created (empty, so the live region exists before it speaks) on first use. */
function mountMessage(): HTMLElement {
  if (builtIn?.isConnected === true) return builtIn;
  const element = document.createElement("div");
  element.setAttribute("role", "status");
  element.setAttribute("data-whippet-offline", "");
  // Through the CSSOM, which a strict `style-src` allows; restyle with `[data-whippet-offline]`.
  Object.assign(element.style, {
    position: "fixed",
    insetInline: "1rem",
    top: "1rem",
    zIndex: "2147483000",
    maxWidth: "32rem",
    marginInline: "auto",
    borderRadius: "0.5rem",
    background: "#1f2328",
    color: "#ffffff",
    font: "0.9375rem/1.4 system-ui, sans-serif",
    textAlign: "center",
  });
  document.body.append(element);
  builtIn = element;
  return element;
}

/** Writes the built-in message; empty, it takes no space but stays a live region, so its next text is heard. */
function say(element: HTMLElement, text: string): void {
  element.textContent = text;
  element.style.padding = text === "" ? "0" : "0.5rem 1rem";
}

/**
 * Shows or hides the indicator for `offline`. Authors' `[data-offline]` elements win over the built-in message.
 *
 * @example
 * ```ts
 * showOffline(!navigator.onLine);
 * ```
 */
export function showOffline(offline: boolean): void {
  const own = document.querySelectorAll<HTMLElement>("[data-offline]");
  for (const element of own) element.hidden = !offline;
  if (own.length > 0) return;
  // The built-in message is only for pages that queue actions; others keep their own way of saying it.
  if (builtIn === null && document.querySelector("[data-w-on*='\"queue']") === null) return;
  const message = mountMessage();
  const labels = appLabels();
  if (offline) say(message, labels.offline);
  else if (message.textContent !== "") {
    // Said once, then gone: the visitor knows the queue is being sent.
    say(message, labels.online);
    setTimeout(() => {
      if (navigator.onLine) say(message, "");
    }, 3000);
  }
}

/**
 * Starts following the browser's connection state, once per page.
 *
 * @example
 * ```ts
 * watchOffline();
 * ```
 */
export function watchOffline(): void {
  if (watching) {
    showOffline(!navigator.onLine);
    return;
  }
  watching = true;
  // The empty region goes in first, so its first message is announced.
  if (document.querySelector("[data-offline]") === null && document.querySelector("[data-w-on*='\"queue']") !== null) {
    mountMessage();
  }
  window.addEventListener("offline", () => {
    showOffline(true);
  });
  window.addEventListener("online", () => {
    showOffline(false);
  });
  if (!navigator.onLine) showOffline(true);
}
