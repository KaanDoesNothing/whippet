/**
 * Runs the `data-w-on` handlers of one live component. Listeners sit on the component's root (and on `window` for
 * `.window`), not on each element, so elements the morph adds, removes or changes need no rebinding: the
 * attribute is read when the event happens.
 */
import { parseHandlers, type Handler } from "./markup";
import { matchesKeys, parseModifiers, timed, type Modifiers } from "./modifiers";

/** Calls an action of the component: queues a request with these arguments. */
export type CallAction = (action: string, args: readonly unknown[]) => void;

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
 * Runs one handler for one event, applying its modifiers. Returns whether it asked to stop propagation.
 */
function runHandler(
  element: Element,
  index: number,
  handler: Handler,
  modifiers: Modifiers,
  event: Event,
  call: CallAction,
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
    call(handler.action, handler.args);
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

/** The handlers of `element` for `event`, with their position and parsed modifiers. */
function handlersFor(element: Element, type: string, onWindow: boolean) {
  return parseHandlers(element.getAttribute("data-w-on"))
    .map((handler, index) => ({ handler, index, modifiers: parseModifiers(handler.modifiers) }))
    .filter(({ handler, modifiers }) => handler.event === type && modifiers.window === onWindow);
}

/** Every event name the handlers inside `root` listen to, split by where they listen. */
function eventNames(root: Element): { onRoot: Set<string>; onWindow: Set<string> } {
  const onRoot = new Set<string>();
  const onWindow = new Set<string>();
  for (const element of root.querySelectorAll("[data-w-on]")) {
    for (const handler of parseHandlers(element.getAttribute("data-w-on"))) {
      (parseModifiers(handler.modifiers).window ? onWindow : onRoot).add(handler.event);
    }
  }
  return { onRoot, onWindow };
}

/**
 * Starts handling the `data-w-on` attributes inside `root`. Call the returned function after every morph: it adds
 * listeners for event names the new HTML introduced.
 *
 * @example
 * ```ts
 * const refresh = listen(root, (action, args) => queue(action, args));
 * morph(root, next);
 * refresh();
 * ```
 */
export function listen(root: Element, call: CallAction): () => void {
  const onRoot = new Set<string>();
  const onWindow = new Set<string>();

  // Bubbling events are handled as they bubble, so `.stop` on an inner element stops its outer ones. Events that
  // do not bubble (focus, blur, mouseenter) are caught on their way down and run the target's own handlers only.
  const handle = (event: Event) => {
    const capturing = event.eventPhase === Event.CAPTURING_PHASE;
    if (capturing === event.bubbles) return;
    const start = event.target instanceof Element ? event.target : null;
    for (let element = start; element !== null && root.contains(element); element = element.parentElement) {
      if (element === root) break;
      let stop = false;
      for (const { handler, index, modifiers } of handlersFor(element, event.type, false)) {
        if (runHandler(element, index, handler, modifiers, event, call)) stop = true;
      }
      if (stop) {
        event.stopPropagation();
        return;
      }
      if (!event.bubbles) return;
    }
  };

  const handleWindow = (event: Event) => {
    for (const element of root.querySelectorAll("[data-w-on]")) {
      for (const { handler, index, modifiers } of handlersFor(element, event.type, true)) {
        runHandler(element, index, handler, modifiers, event, call);
      }
    }
  };

  const refresh = () => {
    const names = eventNames(root);
    for (const name of names.onRoot) {
      if (onRoot.has(name)) continue;
      onRoot.add(name);
      root.addEventListener(name, handle);
      root.addEventListener(name, handle, true);
    }
    for (const name of names.onWindow) {
      if (onWindow.has(name)) continue;
      onWindow.add(name);
      window.addEventListener(name, handleWindow);
    }
  };
  refresh();
  return refresh;
}
