/**
 * The toast region (decision 0513): one `role="status"` element per page, so screen readers announce each message
 * without moving focus. A toast stays for its duration, longer while the pointer or the focus is on the region,
 * and closes with its button or Escape. Both the toasts script (`toasts: true`) and `toast()` in a page's client
 * bundle use this module; the region is found again by its attribute, so the page keeps one.
 */
import { adoptStyles, h, motion, shared } from "../ui/dom";
import { helperLabels } from "../ui/labels";

/**
 * How a toast looks; screen readers announce every tone the same polite way.
 *
 * @example
 * ```ts
 * const tone: ToastTone = "success";
 * toast("Saved", { tone });
 * ```
 */
export type ToastTone = "info" | "success" | "warning" | "error";

/**
 * Options of `toast()`.
 *
 * @example
 * ```ts
 * const options: ToastOptions = { tone: "success", duration: 3000 };
 * ```
 */
export interface ToastOptions {
  /** Default `"info"`. */
  readonly tone?: ToastTone;
  /** Milliseconds before it closes, counted while the region is not hovered or focused. `0` keeps it open. Default 5000. */
  readonly duration?: number;
  /** The dismiss button's accessible name. Default: "Dismiss" in the page's language. */
  readonly dismissLabel?: string;
  /** A second line under the message (decision 0678). */
  readonly description?: string;
  /**
   * A button that sends `event` on `window` (with `detail`) and closes the toast, so a handler such as
   * `on:undo.window={...}` runs it (decision 0678).
   */
  readonly action?: { readonly label: string; readonly event: string; readonly detail?: unknown };
}

const CSS = `[data-w-toasts]{position:fixed;inset:auto 1rem 1rem auto;z-index:2147483000;display:flex;flex-direction:column;gap:.5rem;max-width:min(24rem,calc(100vw - 2rem))}
[data-w-toast]{display:flex;align-items:flex-start;gap:.75rem;padding:.75rem 1rem;border-radius:.5rem;border-left:4px solid #2563eb;background:#fff;color:#111827;box-shadow:0 4px 16px rgb(0 0 0/.15);font:inherit}
[data-w-toast=success]{border-left-color:#15803d}[data-w-toast=warning]{border-left-color:#b45309}[data-w-toast=error]{border-left-color:#b91c1c}
[data-w-toast] p{flex:1;margin:0}[data-w-toast-text]{flex:1;display:grid;gap:.125rem}[data-w-toast-text] p+p{opacity:.8;font-size:.875em}
[data-w-toast] button{all:unset;cursor:pointer;padding:0 .25rem;border-radius:.25rem;font-size:1.25rem;line-height:1}
[data-w-toast] button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
@media (prefers-color-scheme:dark){:root:not(.light) [data-w-toast]{background:#1f2937;color:#f9fafb}}
:root.dark [data-w-toast]{background:#1f2937;color:#f9fafb}`;

/** Pause and resume of every open toast's timer, by the region they belong to. */
interface Region {
  readonly element: HTMLElement;
  readonly timers: Set<{ pause: () => void; resume: () => void }>;
  paused: boolean;
}

const state = shared<{ region: Region | null }>("whippet.toasts", () => ({ region: null }));

/**
 * The page's toast region, created (and added to `body`) on first use or after a page swap removed it.
 *
 * @example
 * ```ts
 * mountToasts(); // before the first toast, so the live region exists when the message arrives
 * ```
 */
export function mountToasts(): Region {
  const known = state.region;
  if (known?.element.isConnected === true) return known;
  adoptStyles("whippet.toasts.css", CSS);
  const element = h("div", {
    "data-w-toasts": "",
    role: "status",
    "aria-live": "polite",
    "aria-label": helperLabels().notifications,
  });
  const region: Region = { element, timers: new Set(), paused: false };
  const pause = (paused: boolean) => () => {
    // Focus moving between two toasts leaves and enters; only a real change counts.
    if (region.paused === paused) return;
    region.paused = paused;
    for (const timer of region.timers) {
      if (paused) timer.pause();
      else timer.resume();
    }
  };
  element.addEventListener("mouseenter", pause(true));
  element.addEventListener("mouseleave", () => {
    if (!element.contains(document.activeElement)) pause(false)();
  });
  element.addEventListener("focusin", pause(true));
  element.addEventListener("focusout", (event) => {
    if (!element.contains(event.relatedTarget instanceof Node ? event.relatedTarget : null)) pause(false)();
  });
  document.body.append(element);
  state.region = region;
  return region;
}

/**
 * Shows `message` in the toast region and returns a function that closes it early.
 *
 * @example
 * ```ts
 * const close = showToast("Saved", { tone: "success" });
 * ```
 */
export function showToast(message: string, options: ToastOptions = {}): () => void {
  const region = mountToasts();
  const close = h("button", { type: "button", "aria-label": options.dismissLabel ?? helperLabels().dismiss }, ["×"]);
  const tone = options.tone ?? "info";
  const text = h("div", { "data-w-toast-text": "" }, [h("p", {}, [message])]);
  if (options.description !== undefined) text.append(h("p", {}, [options.description]));
  const item = h("div", { "data-w-toast": tone }, [text]);
  const action = options.action;
  if (action !== undefined) {
    const run = h("button", { type: "button", "data-w-toast-action": "" }, [action.label]);
    run.addEventListener("click", () => {
      window.dispatchEvent(new CustomEvent(action.event, { detail: action.detail }));
      dismiss();
    });
    item.append(run);
  }
  item.append(close);
  let left = options.duration ?? 5000;
  let started = 0;
  let handle: ReturnType<typeof setTimeout> | undefined;
  const timer = {
    pause: () => {
      clearTimeout(handle);
      left -= Date.now() - started;
    },
    resume: () => {
      started = Date.now();
      if (left > 0 && options.duration !== 0) handle = setTimeout(dismiss, left);
    },
  };
  let closed = false;
  function dismiss(): void {
    if (closed) return;
    closed = true;
    clearTimeout(handle);
    region.timers.delete(timer);
    // Focus on the closing toast would be lost; give it to the region's next toast, or leave the region.
    const focused = item.contains(document.activeElement);
    void motion(item, "out").then(() => {
      item.remove();
      if (focused) region.element.querySelector("button")?.focus();
      // With no toast left under the pointer or focus, nothing would ever resume the timers.
      if (region.element.childElementCount === 0) region.paused = false;
    });
  }
  close.addEventListener("click", dismiss);
  item.addEventListener("keydown", (event) => {
    if (event.key === "Escape") dismiss();
  });
  region.element.append(item);
  region.timers.add(timer);
  void motion(item, "in");
  if (!region.paused) timer.resume();
  else started = Date.now();
  return dismiss;
}
