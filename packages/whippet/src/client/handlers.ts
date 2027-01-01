/**
 * Runs the `data-w-on` handlers of one root: a live component (`data-whippet`) or a client component
 * (`data-w-client`, decision 0270). Listeners sit on the root (and on `window` for `.window`), not on each
 * element, so elements the morph adds, removes or changes need no rebinding: the attribute is read when the event
 * happens. An element belongs to its nearest root, so the handlers of a component inside another one run once,
 * with their own component's scope.
 */
import { parseHandlers, type Handler } from "./markup";
import { matchesKeys, parseModifiers, timed, waitsWhileTyping, type Modifiers } from "./modifiers";
import { isTyping } from "./ui/dom";

/** Runs one handler of `element` for `event`: calls its action, or its compiled function. */
export type Invoke = (element: Element, handler: Handler, event: Event) => void;

/** Every element that is a root of its own: a live component or a client component. */
export const ROOTS = "[data-w-client],[data-whippet]";

/**
 * The root `element` belongs to: the nearest live or client component around it, itself included, or further out
 * by `data-w-up` roots when the element is content its author passed to a component (decision 0672).
 *
 * @example
 * ```ts
 * if (ownerRoot(button) === root) run(button);
 * ```
 */
export function ownerRoot(element: Element): Element | null {
  return rootAt(element, Number(element.getAttribute("data-w-up")) || 0);
}

/** The root `up` roots out from the nearest one around `element`. */
function rootAt(element: Element, up: number): Element | null {
  let root = element.closest(ROOTS);
  for (let left = up; left > 0 && root !== null; left--) root = root.parentElement?.closest(ROOTS) ?? null;
  return root;
}

/**
 * The root a handler of `element` runs in: its own `up` (a forwarded handler, decision 0671), or the element's.
 *
 * @example
 * ```ts
 * if (runsIn(element, handler) === root) invoke(element, handler, event);
 * ```
 */
export function runsIn(element: Element, handler: Handler): Element | null {
  return handler.up === undefined ? ownerRoot(element) : rootAt(element, handler.up);
}

/** `.once` handlers that already ran, by element and handler position. */
const fired = new WeakMap<Element, Set<string>>();
/** Debounced and throttled calls, by element and handler position; each remembers the latest call to make. */
const timers = new WeakMap<Element, Map<string, { run: () => void; latest: { next: () => void } }>>();

function isKeyboard(event: Event): event is KeyboardEvent {
  return "key" in event && typeof event.key === "string";
}

function keysMatch(keys: readonly string[], event: Event): boolean {
  if (keys.length === 0) return true;
  if (isKeyboard(event)) return matchesKeys(keys, event);
  // Mouse and pointer events carry the system keys (`click.ctrl`) but no key name.
  if (event instanceof MouseEvent) return matchesKeys(keys, { ...pickSystem(event), key: "" });
  return false;
}

function pickSystem(event: MouseEvent) {
  return { ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, metaKey: event.metaKey };
}

/**
 * Runs `run` with `event.currentTarget` reading `element`, then restores the browser's own value. The listener sits
 * on the root, so without this a handler would see the root; with it, `$event.currentTarget` is the element the
 * `on:` attribute is written on, as with a listener of its own (decision 0592). The value is an own property of
 * this one event object, removed as soon as the handler returns, so other listeners never see it.
 *
 * @example
 * ```ts
 * withCurrentTarget(event, button, () => handler(event)); // inside: event.currentTarget === button
 * ```
 */
export function withCurrentTarget(event: Event, element: Element, run: () => void): void {
  let shadowed = false;
  try {
    Object.defineProperty(event, "currentTarget", { configurable: true, get: () => element });
    shadowed = true;
  } catch {
    // An event that cannot take the property keeps the browser's value; the handler still runs.
  }
  try {
    run();
  } finally {
    if (shadowed) Reflect.deleteProperty(event, "currentTarget");
  }
}

/**
 * Runs one handler for one event, applying its modifiers. Returns whether it asked to stop propagation.
 */
function runHandler(
  element: Element,
  index: number,
  handler: Handler,
  modifiers: Modifiers,
  event: Event,
  invoke: Invoke,
): boolean {
  if (modifiers.self && event.target !== element) return false;
  if (!keysMatch(modifiers.keys, event)) return false;
  const key = `${handler.event}#${String(index)}`;
  if (modifiers.once) {
    const done = fired.get(element) ?? new Set<string>();
    if (done.has(key)) return false;
    done.add(key);
    fired.set(element, done);
  }
  if (modifiers.prevent) event.preventDefault();
  const next = () => {
    withCurrentTarget(event, element, () => {
      invoke(element, handler, event);
    });
  };
  if (modifiers.debounce === null && modifiers.throttle === null) next();
  else {
    const byKey = timers.get(element) ?? new Map<string, { run: () => void; latest: { next: () => void } }>();
    timers.set(element, byKey);
    let entry = byKey.get(key);
    if (entry === undefined) {
      const latest = { next };
      entry = {
        run: timed(() => {
          latest.next();
        }, modifiers),
        latest,
      };
      byKey.set(key, entry);
    }
    // The arguments may have changed in a morph since the first call; the call that finally runs uses the latest.
    entry.latest.next = next;
    entry.run();
  }
  return modifiers.stop;
}

/** The handlers of `element` for `event` that run in `root`, with their position and parsed modifiers. */
function handlersFor(element: Element, type: string, onWindow: boolean, root: Element) {
  return parseHandlers(element.getAttribute("data-w-on"))
    .map((handler, index) => ({ handler, index, modifiers: parseModifiers(handler.modifiers) }))
    .filter(
      ({ handler, modifiers }) =>
        handler.event === type && modifiers.window === onWindow && runsIn(element, handler) === root,
    );
}

/** The elements with handlers that run in `root`, the root included. */
function ownHandlers(root: Element): Element[] {
  const all = [...root.querySelectorAll("[data-w-on]")];
  if (root.hasAttribute("data-w-on")) all.unshift(root);
  return all.filter((element) =>
    parseHandlers(element.getAttribute("data-w-on")).some((handler) => runsIn(element, handler) === root),
  );
}

/** Every event name the handlers of `root` listen to, split by where they listen. */
function eventNames(root: Element): { onRoot: Set<string>; onWindow: Set<string> } {
  const onRoot = new Set<string>();
  const onWindow = new Set<string>();
  for (const element of ownHandlers(root)) {
    for (const handler of parseHandlers(element.getAttribute("data-w-on"))) {
      if (runsIn(element, handler) !== root) continue;
      (parseModifiers(handler.modifiers).window ? onWindow : onRoot).add(handler.event);
    }
  }
  return { onRoot, onWindow };
}

/** Per dialog, how many of the browser's `close` events are still to come for closes handed on early. */
const early = new WeakMap<Element, number>();
/** Sees dialogs close, from the first `listen()` on. */
let closes: MutationObserver | undefined;

/**
 * A dialog closes at once, but the browser fires its `close` in a later task and may run a key pressed meanwhile
 * first: Enter right after Escape set `open = true` while `on:close={open = false}` had not run, and the late event
 * then closed the state of the reopened dialog (decision 0867). So the runtime fires `close` on a dialog with
 * handlers as soon as it sees it closed (in the microtask after, or before any handler runs), and drops the
 * browser's own when it comes. Counting one too many only drops a duplicate.
 */
function deliverCloses(records: MutationRecord[]): void {
  const closed = new Set<HTMLDialogElement>();
  for (const { target, oldValue } of records) {
    if (!(target instanceof HTMLDialogElement) || oldValue === null || !target.hasAttribute("data-w-on")) continue;
    early.set(target, (early.get(target) ?? 0) + 1);
    closed.add(target);
  }
  // Closed and opened again meanwhile: nothing to hand on, and the browser's events are stale (decision 0681).
  for (const dialog of closed) if (!dialog.open) dialog.dispatchEvent(new Event("close"));
}

function watchCloses(): MutationObserver {
  const observer = new MutationObserver(deliverCloses);
  observer.observe(document.documentElement, { attributeFilter: ["open"], attributeOldValue: true, subtree: true });
  // Before every other listener: the page has seen this close already.
  window.addEventListener(
    "close",
    (event) => {
      const dialog = event.target;
      const left = dialog instanceof Element ? early.get(dialog) : undefined;
      if (!event.isTrusted || !(dialog instanceof Element) || left === undefined) return;
      if (left > 1) early.set(dialog, left - 1);
      else early.delete(dialog);
      event.stopImmediatePropagation();
    },
    true,
  );
  return observer;
}

/** Hands on the closes not handed on yet, so no handler reads state from before one (decision 0867). */
function flushCloses(): void {
  if (closes !== undefined) deliverCloses(closes.takeRecords());
}

/**
 * Starts handling the `data-w-on` attributes that belong to `root`. Call `refresh` after every morph: it adds
 * listeners for event names the new HTML introduced. Call `stop` when the root left the page: listeners on the
 * root go with it, but `.window` ones would keep running.
 *
 * @example
 * ```ts
 * const handlers = listen(root, (element, handler) => {
 *   if ("action" in handler) queue(handler.action, handler.args);
 * });
 * morph(root, next);
 * handlers.refresh();
 * ```
 */
export function listen(root: Element, invoke: Invoke): { refresh: () => void; stop: () => void } {
  const onRoot = new Set<string>();
  const onWindow = new Set<string>();
  closes ??= watchCloses();

  // Bubbling events are handled as they bubble, so `.stop` on an inner element stops its outer ones (and the
  // roots around this one, whose listeners come later). Events that do not bubble (focus, blur, mouseenter) are
  // caught on their way down and run the target's own handlers only.
  // Two listeners, because at the target itself (a root with its own handlers) both phases fire.
  const handle = (event: Event) => {
    flushCloses();
    // The browser fires a dialog's `close` in a task of its own. When the dialog opened again before that task
    // ran, the event is stale: `on:close={open = false}` would close it again (decision 0681).
    if (event.type === "close" && event.target instanceof HTMLDialogElement && event.target.open) return;
    const start = event.target instanceof Element ? event.target : null;
    for (let element = start; element !== null && root.contains(element); element = element.parentElement) {
      let stop = false;
      for (const { handler, index, modifiers } of handlersFor(element, event.type, false, root)) {
        if (runHandler(element, index, handler, modifiers, event, invoke)) stop = true;
      }
      if (stop) {
        event.stopPropagation();
        return;
      }
      if (!event.bubbles || element === root) return;
    }
  };

  const handleWindow = (event: Event) => {
    flushCloses();
    for (const element of ownHandlers(root)) {
      // A listed shortcut (`data-shortcut`) of single keys waits while the visitor types (decision 0516).
      const shortcut = element.hasAttribute("data-shortcut") && isTyping(event.target);
      for (const { handler, index, modifiers } of handlersFor(element, event.type, true, root)) {
        if (shortcut && waitsWhileTyping(modifiers.keys)) continue;
        runHandler(element, index, handler, modifiers, event, invoke);
      }
    }
  };

  const refresh = () => {
    const names = eventNames(root);
    for (const name of names.onRoot) {
      if (onRoot.has(name)) continue;
      onRoot.add(name);
      root.addEventListener(name, (event) => {
        if (event.bubbles) handle(event);
      });
      root.addEventListener(
        name,
        (event) => {
          if (!event.bubbles) handle(event);
        },
        true,
      );
    }
    for (const name of names.onWindow) {
      if (onWindow.has(name)) continue;
      onWindow.add(name);
      window.addEventListener(name, handleWindow);
    }
  };
  refresh();
  return {
    refresh,
    stop: () => {
      for (const name of onWindow) window.removeEventListener(name, handleWindow);
      onWindow.clear();
    },
  };
}
