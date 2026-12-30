/**
 * One live component in the browser: its snapshot, the bound values changed since the last request, its queue of
 * requests, and what each answer does (decision 0170).
 *
 * Requests of one component run one after another, each with the snapshot the previous answer signed, so
 * overlapping clicks are applied in order and none works on stale state. Components do not wait for each other.
 */
import { animator } from "./animate/hooks";
import type { LiveLink } from "./client";
import { boundValue } from "./fields";
import { listen } from "./handlers";
import { parseBindings, parsePending, pendingValue } from "./markup";
import { morph } from "./morph";
import { hideNotice, showNotice } from "./notice";
import { inputCount, restoreView, saveView } from "./preserve";
import { redirectTarget, sendAction, type DispatchedEvent } from "./protocol";
import { effect, reactive, release } from "./signals";

const OFFLINE_MESSAGE = "Could not reach the server. Nothing you typed is lost; try again when you are back online.";
const ERROR_MESSAGE = "Something went wrong and the change was not saved. Please try again.";

/** How many requests of each action are queued or running; `pending()` without a name reads `any`. */
interface Pending {
  any: number;
  byAction: Record<string, number>;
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

/** Morph hooks of a live update: what the server's HTML does not know about the page stays. */
const LIVE_UPDATE = {
  updating: (element: Element, next: Element) => {
    // An open dialog stays open: the server's HTML never has `open`, and removing it would break a modal.
    if (element instanceof HTMLDialogElement && element.open) next.setAttribute("open", "");
    // A class-based transition in progress keeps its classes (decision 0353).
    const classes = animator()?.classes(element) ?? [];
    if (classes.length > 0) next.classList.add(...classes);
  },
};

/** Fires each dispatched event on the root; it bubbles to the document and `window`. */
function dispatchAll(root: Element, events: readonly DispatchedEvent[]): void {
  for (const { name, detail } of events) {
    root.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
}

/** A connected live component: its actions for the client components inside, and a way to stop it. */
export interface LiveConnection extends LiveLink {
  /** Stops its effect, its `.window` listeners and its queue, once the root left the page. */
  release(): void;
}

/** What the client components need from {@link connect}: which bindings are theirs, and a call after a morph. */
export interface LiveHooks {
  /** Whether a `data-w-bind` path of `element` is client state, which is never sent (decision 0270). */
  readonly isClientBinding: (element: Element, path: string) => boolean;
  /** Runs after every morph, to connect new client roots and apply client bindings again. */
  readonly morphed: (root: Element) => void;
}

/**
 * Connects one `data-whippet` root: runs its handlers, records its bound values and sends its actions to
 * `endpoint`. Returns its actions and `pending()`, for the client components inside it.
 *
 * @example
 * ```ts
 * for (const root of document.querySelectorAll("[data-whippet]")) connect(root, "/_whippet", hooks);
 * ```
 */
export function connect(root: Element, endpoint: string, hooks: LiveHooks): LiveConnection {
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
      if (hooks.isClientBinding(element, path)) continue;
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
    // Leaving elements go now; positions for `animate:flip` are measured before anything moves (decision 0352).
    const animated = animator()?.morphing(root);
    morph(root, target, animated === undefined ? LIVE_UPDATE : { ...LIVE_UPDATE, removing: animated.removing });
    restoreView(view);
    handlers.refresh();
    hooks.morphed(root);
    animated?.after();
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

  const handlers = listen(root, (_element, handler) => {
    // Compiled functions only exist in client components, which handle their own elements.
    if ("action" in handler) call(handler.action, handler.args);
  });
  const pendingEffect = effect(() => {
    applyPending(root, pending, restoreFocus);
  });
  return {
    release: () => {
      leaving = true;
      release(pendingEffect);
      handlers.stop();
    },
    call,
    pending: (action) => (action === undefined ? pending.any : (pending.byAction[action] ?? 0)) > 0,
  };
}
