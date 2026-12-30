/**
 * One live component in the browser: its snapshot, the bound values changed since the last request, its queue of
 * requests, and what each answer does (decision 0170).
 *
 * Requests of one component run one after another, each with the snapshot the previous answer signed, so
 * overlapping clicks are applied in order and none works on stale state. Components do not wait for each other.
 */
import { effect, morph, reactive } from "./alpine";
import { listen } from "./handlers";
import { parseBindings, parsePending, pendingValue } from "./markup";
import { hideNotice, showNotice } from "./notice";
import { inputCount, restoreView, saveView } from "./preserve";
import { redirectTarget, sendAction, type DispatchedEvent } from "./protocol";

const OFFLINE_MESSAGE = "Could not reach the server. Nothing you typed is lost; try again when you are back online.";
const ERROR_MESSAGE = "Something went wrong and the change was not saved. Please try again.";

/** How many requests of each action are queued or running; `pending()` without a name reads `any`. */
interface Pending {
  any: number;
  byAction: Record<string, number>;
}

/** The value a bound field holds, as the server's `t` schema expects it. */
function boundValue(element: Element, property: "value" | "checked"): unknown {
  if (element instanceof HTMLInputElement) {
    if (property === "checked") return element.checked;
    // Numbers stay numbers for `t.Number()`; an empty or invalid field is sent as typed, and the schema decides.
    if ((element.type === "number" || element.type === "range") && element.value !== "") {
      return Number.isFinite(element.valueAsNumber) ? element.valueAsNumber : element.value;
    }
    return element.value;
  }
  if (element instanceof HTMLSelectElement && element.multiple) {
    return [...element.selectedOptions].map((option) => option.value);
  }
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return element.value;
  return null;
}

/** Sets or removes every `data-w-pending` attribute inside `root` to match `pending`. */
function applyPending(root: Element, pending: Pending, restoreFocus: { element: HTMLElement | null }): void {
  for (const element of root.querySelectorAll("[data-w-pending]")) {
    for (const { attribute, action } of parsePending(element.getAttribute("data-w-pending"))) {
      const busy = (action === null ? pending.any : (pending.byAction[action] ?? 0)) > 0;
      const value = pendingValue(attribute, busy);
      // Disabling the focused button would drop focus on the page; it comes back when the button is enabled.
      if (busy && attribute === "disabled" && element === document.activeElement && element instanceof HTMLElement) {
        restoreFocus.element = element;
      }
      if (value === null) element.removeAttribute(attribute);
      else if (element.getAttribute(attribute) !== value) element.setAttribute(attribute, value);
    }
  }
  const back = restoreFocus.element;
  if (back !== null && !back.hasAttribute("disabled") && (document.activeElement ?? document.body) === document.body) {
    restoreFocus.element = null;
    if (back.isConnected) back.focus();
  }
}

/** Fires each dispatched event on the root; it bubbles to the document and `window`. */
function dispatchAll(root: Element, events: readonly DispatchedEvent[]): void {
  for (const { name, detail } of events) {
    root.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
}

/**
 * Connects one `data-whippet` root: runs its handlers, records its bound values and sends its actions to
 * `endpoint`.
 *
 * @example
 * ```ts
 * for (const root of document.querySelectorAll("[data-whippet]")) connect(root, "/_whippet");
 * ```
 */
export function connect(root: Element, endpoint: string): void {
  let snapshot = root.getAttribute("data-whippet") ?? "";
  /** Bound values changed since the last request, by state path; sent with the next action. */
  const changed = new Map<string, unknown>();
  const pending = reactive<Pending>({ any: 0, byAction: {} });
  const restoreFocus: { element: HTMLElement | null } = { element: null };
  let queue: Promise<void> = Promise.resolve();
  /** Set once the page is navigating away; later requests are not sent. */
  let leaving = false;

  const recordBinding = (event: Event) => {
    const element = event.target;
    if (!(element instanceof Element) || !root.contains(element)) return;
    for (const { property, path } of parseBindings(element.getAttribute("data-w-bind"))) {
      // A radio button bound to a value sets it when it becomes the checked one.
      if (element instanceof HTMLInputElement && element.type === "radio" && property === "value") {
        if (element.checked) changed.set(path, element.value);
      } else changed.set(path, boundValue(element, property));
    }
  };
  root.addEventListener("input", recordBinding);
  root.addEventListener("change", recordBinding);

  const update = (html: string, next: string, sentAt: number, events: readonly DispatchedEvent[]) => {
    const target = root.cloneNode(false);
    // cloneNode keeps the node type; the root is always an element.
    if (!(target instanceof Element)) return;
    target.innerHTML = html;
    target.setAttribute("data-whippet", next);
    const view = saveView(root, sentAt);
    morph(root, target);
    restoreView(view);
    refreshHandlers();
    applyPending(root, pending, restoreFocus);
    dispatchAll(root, events);
  };

  const run = async (action: string, args: readonly unknown[]): Promise<void> => {
    if (leaving) return;
    const sentAt = inputCount();
    const bindings = Object.fromEntries(changed);
    changed.clear();
    const outcome = await sendAction(endpoint, { snapshot, bindings, action, args });
    switch (outcome.kind) {
      case "update":
        snapshot = outcome.snapshot;
        hideNotice();
        update(outcome.html, outcome.snapshot, sentAt, outcome.events);
        return;
      case "redirect": {
        const location = redirectTarget(outcome.location, window.location.href);
        if (location === null) break;
        leaving = true;
        window.location.assign(location);
        return;
      }
      case "reload":
        leaving = true;
        window.location.reload();
        return;
      case "offline":
        // Values typed meanwhile are newer than the ones that were not delivered.
        for (const [path, value] of Object.entries(bindings)) if (!changed.has(path)) changed.set(path, value);
        showNotice({
          message: OFFLINE_MESSAGE,
          retry: () => {
            call(action, args);
          },
        });
        return;
      case "error":
        showNotice({ message: outcome.message ?? ERROR_MESSAGE });
        return;
    }
    showNotice({ message: ERROR_MESSAGE });
  };

  const call = (action: string, args: readonly unknown[]) => {
    pending.any += 1;
    pending.byAction[action] = (pending.byAction[action] ?? 0) + 1;
    const done = () => {
      pending.any -= 1;
      pending.byAction[action] = (pending.byAction[action] ?? 1) - 1;
    };
    queue = queue
      .then(() => run(action, args))
      // A bug in the runtime must not stop the queue; the visitor is told the change did not go through.
      .catch((error: unknown) => {
        console.error("[whippet] action failed in the browser:", error);
        showNotice({ message: ERROR_MESSAGE });
      })
      .then(done);
  };

  const refreshHandlers = listen(root, call);
  effect(() => {
    applyPending(root, pending, restoreFocus);
  });
}
