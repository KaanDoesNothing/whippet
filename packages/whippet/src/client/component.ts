/**
 * One live component in the browser: its snapshot, the bound values changed since the last request, its queue of
 * requests, and what each answer does (decision 0170).
 *
 * Requests of one component run one after another, each with the snapshot the previous answer signed, so
 * overlapping clicks are applied in order and none works on stale state. Components do not wait for each other.
 */
import { animator } from "./animate/hooks";
import { chunks, withChunk } from "./chunks";
import type { LiveLink } from "./client";
import { boundValue } from "./fields";
import { listen } from "./handlers";
import { HOLD, type CallHold } from "./helpers-link";
import { parseBindings, parsePending, pendingValue } from "./markup";
import { morph } from "./morph";
import { REFRESH } from "./push/events";
import type { NoticeOptions } from "./notice";
import { inputCount, lastInput } from "./preserve";
import { redirectTarget, sendAction, type DispatchedEvent } from "./protocol";
import { effect, reactive, release } from "./signals";

const OFFLINE_MESSAGE = "Could not reach the server. Nothing you typed is lost; try again when you are back online.";
const ERROR_MESSAGE = "Something went wrong and the change was not saved. Please try again.";

/**
 * The notice is a lazy chunk (decision 0612); both calls go through the same load, so they keep their order. The
 * runtime's entry fetches it once the page has loaded, so it can still be shown when the server cannot be reached.
 */
const showNotice = (options: NoticeOptions) => {
  withChunk(chunks.notice, (module) => {
    module.showNotice(options);
  });
};
const hideNotice = () => {
  withChunk(chunks.notice, (module) => {
    module.hideNotice();
  });
};

/** The `view` chunk: saving and restoring focus, scroll and typed values around a morph. */
type View = Awaited<ReturnType<typeof chunks.view>>;

/** What one request takes from the page: the bound values changed before it, and the input count then. */
interface Taken {
  readonly values: readonly (readonly [string, unknown])[];
  readonly sentAt: number;
}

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
      // A file is uploaded once, on `change`; the binding holds the upload until it answers (decision 0456).
      if (element instanceof HTMLInputElement && element.type === "file") {
        // The upload code is a lazy chunk (decision 0612); a chunk that cannot load is a failed upload.
        if (event.type === "change") {
          changed.set(
            path,
            chunks.upload().then(
              (module) => module.uploadFile(element, endpoint),
              () => "",
            ),
          );
        }
        continue;
      }
      // A radio button bound to a value sets it when it becomes the checked one.
      if (element instanceof HTMLInputElement && element.type === "radio" && property === "value") {
        if (element.checked) changed.set(path, element.value);
      } else changed.set(path, boundValue(element, property));
    }
  };
  root.addEventListener("input", recordBinding);
  root.addEventListener("change", recordBinding);

  const update = (
    html: string,
    next: string,
    sentAt: number,
    events: readonly DispatchedEvent[],
    listen: string | null | undefined,
    view: View | null,
  ) => {
    const target = root.cloneNode(false);
    // cloneNode keeps the node type; the root is always an element.
    if (!(target instanceof Element)) return;
    target.innerHTML = html;
    target.setAttribute("data-whippet", next);
    // The renewed token of a listening component (decision 0422); the push script reads it when it reconnects.
    if (typeof listen === "string") target.setAttribute("data-w-listen", listen);
    else if (listen === null) target.removeAttribute("data-w-listen");
    const saved = view?.saveView(root, sentAt, lastInput);
    // Leaving elements go now; positions for `animate:flip` are measured before anything moves (decision 0352).
    const animated = animator()?.morphing(root);
    morph(root, target, animated === undefined ? LIVE_UPDATE : { ...LIVE_UPDATE, removing: animated.removing });
    if (saved !== undefined) view?.restoreView(saved);
    handlers.refresh();
    hooks.morphed(root);
    animated?.after();
    applyPending(root, pending, restoreFocus);
    dispatchAll(root, events);
  };

  /** Lets the helpers script hold a call (decision 0530); `undefined` when nothing does. */
  const hold = (offline: boolean, args: readonly unknown[], modifiers: readonly string[]) => {
    const detail: CallHold = { offline, args, modifiers };
    document.dispatchEvent(new CustomEvent(HOLD, { detail }));
    return detail.wait;
  };

  /**
   * Takes the bound values changed so far for one request, with the input count: what is typed after this moment
   * goes with the next request, and survives this one's answer.
   */
  const take = (): Taken => {
    const values = [...changed];
    changed.clear();
    return { values, sentAt: inputCount() };
  };

  /** The id of the last push event that asked for a refresh not yet sent. */
  let pushed: string | null = null;
  /**
   * Runs one action, or a refresh (decision 0424) when `action` is `null`, with the values `taken` when it was
   * called: an action queued behind another request sends what the page held when it was called, not what was
   * typed while it waited (decision 0766). An action the helpers hold after the server could not be reached
   * (`.queue`, decision 0536) is tried again when they say, holding back the calls after it, with the values it
   * was first sent with (`carried`).
   */
  const run = async (
    action: string | null,
    args: readonly unknown[],
    modifiers: readonly string[] = [],
    taken: Taken = take(),
    carried: Readonly<Record<string, unknown>> | null = null,
  ): Promise<void> => {
    if (leaving) return;
    const { sentAt } = taken;
    // A file still uploading is waited for: its binding is a promise of the token.
    const bindings =
      carried ??
      Object.fromEntries(
        await Promise.all(taken.values.map(async ([path, value]): Promise<[string, unknown]> => [path, await value])),
      );
    // A refresh the push stream asked for names its event, so the server links it to the publish (decision 0764).
    const event = action === null ? pushed : null;
    if (action === null) pushed = null;
    // The view chunk (decision 0612) loads alongside the request, so an answer never waits for it on its own.
    const [outcome, view] = await Promise.all([
      sendAction(
        endpoint,
        action === null
          ? { snapshot, bindings, refresh: true, ...(event === null ? {} : { event }) }
          : { snapshot, bindings, action, args },
      ),
      chunks.view().catch(() => null),
    ]);
    switch (outcome.kind) {
      case "update":
        snapshot = outcome.snapshot;
        if (action !== null) hideNotice();
        // Without the chunk the update still applies; only focus, scroll and typed values are not kept.
        if (view === null) console.error("[whippet] part of the runtime did not load; the view was not kept.");
        update(outcome.html, outcome.snapshot, sentAt, outcome.events, outcome.listen, view);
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
      case "offline": {
        const later = action !== null && hold(true, args, modifiers);
        if (later) {
          // Values typed meanwhile wait for the next call: nothing new is taken.
          if (await later) await run(action, args, modifiers, { values: [], sentAt: inputCount() }, bindings);
          return;
        }
        // Values typed meanwhile are newer than the ones that were not delivered.
        for (const [path, value] of Object.entries(bindings)) if (!changed.has(path)) changed.set(path, value);
        // A refresh nobody asked for fails quietly; the push script reconnects and the next one catches up.
        if (action === null) return;
        showNotice({
          message: OFFLINE_MESSAGE,
          retry: () => {
            call(action, args);
          },
        });
        return;
      }
      case "error":
        if (action === null) console.error("[whippet] refresh failed:", outcome.message ?? outcome.status);
        else showNotice({ message: outcome.message ?? ERROR_MESSAGE });
        return;
    }
    showNotice({ message: ERROR_MESSAGE });
  };

  const call = (action: string, args: readonly unknown[], modifiers: readonly string[] = []) => {
    // One counter per action, and one per action with its arguments, as JSON: `pending(toggle, 3)` reads
    // `toggle[3]` (decision 0531).
    const key = action + JSON.stringify(args);
    pending.any += 1;
    pending.byAction[action] = (pending.byAction[action] ?? 0) + 1;
    pending.byAction[key] = (pending.byAction[key] ?? 0) + 1;
    const done = () => {
      pending.any -= 1;
      pending.byAction[action] = (pending.byAction[action] ?? 1) - 1;
      pending.byAction[key] = (pending.byAction[key] ?? 1) - 1;
    };
    const send = () => {
      // Taken now, not when the queue reaches it: a request in flight (a refresh, say) must not let the next
      // message typed meanwhile be sent in this one's place.
      const taken = take();
      queue = queue
        .then(() => run(action, args, modifiers, taken))
        // A bug in the runtime must not stop the queue; the visitor is told the change did not go through.
        .catch((error: unknown) => {
          console.error("[whippet] action failed in the browser:", error);
          showNotice({ message: ERROR_MESSAGE });
        })
        .then(done);
    };
    // The call counts as pending while a helper holds it (Undo), so `pending(remove, id)` hides the row at once.
    const held = hold(false, args, modifiers);
    if (!held) send();
    // A page that is leaving sends nothing: `run` checks `leaving` first.
    else
      void held.then((go) => {
        if (go) send();
        else done();
      });
  };

  // A refresh waiting in the queue already covers every later publish (decision 0424).
  let refreshQueued = false;
  const refresh = (event: Event) => {
    // The newest event id wins: one refresh covers every publish before it.
    if (event instanceof CustomEvent && typeof event.detail === "string") pushed = event.detail;
    if (refreshQueued || leaving) return;
    refreshQueued = true;
    queue = queue
      .then(() => {
        refreshQueued = false;
        return run(null, []);
      })
      .catch((error: unknown) => {
        console.error("[whippet] refresh failed in the browser:", error);
      });
  };
  root.addEventListener(REFRESH, refresh);

  const handlers = listen(root, (_element, handler, event) => {
    // Compiled functions only exist in client components, which handle their own elements.
    if ("action" in handler) call(handler.action, handler.args, handler.modifiers);
    // A binding on a component call (decision 0671): sent with the next action, like a bound field.
    else if ("bind" in handler && event instanceof CustomEvent) changed.set(handler.bind, event.detail);
  });
  const pendingEffect = effect(() => {
    applyPending(root, pending, restoreFocus);
  });
  return {
    release: () => {
      leaving = true;
      root.removeEventListener(REFRESH, refresh);
      release(pendingEffect);
      handlers.stop();
    },
    call,
    pending: (action, args) =>
      (action === undefined ? pending.any : (pending.byAction[args ? action + JSON.stringify(args) : action] ?? 0)) > 0,
  };
}
