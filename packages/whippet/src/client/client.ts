/**
 * Client components in the browser (decisions 0260 and 0270): each `data-w-client` root gets its own reactive
 * state from `data-w-state`, the page's store instances, and runs the compiled functions of its module for its
 * handlers and for `data-w-show`, `-text`, `-attr`, `-class`, `-style` and client `data-w-bind`. Nothing is
 * evaluated from strings: the functions come from the page's bundled script, which calls {@link register}.
 *
 * One effect per root applies all of its bindings, so a change of state, of a store or of `pending()` updates the
 * DOM, and so does a morph of a live component around or inside it, which calls {@link connectAll}.
 */
import { effect, reactive, release } from "./signals";
import { useAnimator } from "./animate/hooks";
import { setShown } from "./dialog";
import { boundValue } from "./fields";
import { listen, ownerRoot } from "./handlers";
import { attributeValue, parseBindings, parseIndexed, parseObject } from "./markup";
import { useStore } from "./stores";
import { toText } from "../server/escape";

/** A compiled function of a client module: an expression, or a handler with the event as `$event`. */
export type ClientFn = (scope: Scope, event?: Event) => unknown;

/**
 * The default export of a compiled client module (decision 0270).
 *
 * @example
 * ```ts
 * const module: ClientModule = { fns: [(scope) => scope.state.open] };
 * ```
 */
export interface ClientModule {
  readonly state?: (init: Record<string, unknown>) => Record<string, unknown>;
  readonly stores?: Readonly<Record<string, unknown>>;
  readonly fns: readonly ClientFn[];
  /** The page's animations, in the modules of components with a transition (decision 0352). */
  readonly animator?: unknown;
}

/**
 * What a compiled function receives (decision 0270).
 *
 * @example
 * ```ts
 * const toggle: ClientFn = (scope) => {
 *   scope.state.open = !scope.state.open;
 * };
 * ```
 */
export interface Scope {
  readonly state: Record<string, unknown>;
  readonly stores: Readonly<Record<string, Record<string, unknown>>>;
  readonly el: Element;
  cap(path: string): unknown;
  pending(action?: string): boolean;
  call(action: string, args: readonly unknown[]): void;
}

/** The actions of the live component around a client root. */
export interface LiveLink {
  call(action: string, args: readonly unknown[]): void;
  pending(action?: string): boolean;
}

interface Connected {
  readonly state: Record<string, unknown>;
  readonly stores: Record<string, Record<string, unknown>>;
  /** Applies every binding now. Once connected, it is the root's effect, which also tracks what it read. */
  readonly apply: () => void;
  /** Listens to event names the DOM gained. */
  readonly refresh: () => void;
  /** Removes its `.window` listeners, once the root left the page. */
  readonly stop: () => void;
  /** Runs one function of the module for `el`, as its bindings do. */
  readonly run: (index: number, el: Element) => unknown;
}

const modules = new Map<string, ClientModule>();
const roots = new Map<Element, Connected>();
let liveFor: (root: Element) => LiveLink | null = () => null;

/**
 * Tells client roots how to reach the live component around them. Called once by the runtime's entry.
 *
 * @example
 * ```ts
 * setLiveLookup((root) => links.get(root.closest("[data-whippet]")!) ?? null);
 * ```
 */
export function setLiveLookup(lookup: (root: Element) => LiveLink | null): void {
  liveFor = lookup;
}

/** The nearest captured value of `path` from `element` up to `root` (decision 0260: exact paths only). */
function capture(element: Element, root: Element, path: string): unknown {
  for (let node: Element | null = element; node !== null; node = node.parentElement) {
    const values = parseObject(node.getAttribute("data-w-cap"));
    if (values !== null && Object.hasOwn(values, path)) return values[path];
    if (node === root) break;
  }
  return undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The object and key a client binding path writes, or `null` when the path is not client state or a store. */
function target(connected: Connected, path: string): [Record<string, unknown>, string] | null {
  const names = path.split(".");
  const first = names[0] ?? "";
  let object: unknown = Object.hasOwn(connected.state, first)
    ? connected.state
    : Object.hasOwn(connected.stores, first)
      ? connected.stores
      : null;
  for (const name of names.slice(0, -1)) object = isObject(object) ? object[name] : null;
  return isObject(object) ? [object, names.at(-1) ?? ""] : null;
}

/**
 * Whether a `data-w-bind` path of `element` is client-side (client state or a store of its component), so the
 * live component around it must not send it to the server.
 *
 * @example
 * ```ts
 * if (!isClientBinding(input, "open")) changed.set("open", input.value);
 * ```
 */
export function isClientBinding(element: Element, path: string): boolean {
  const root = ownerRoot(element);
  const connected = root === null ? undefined : roots.get(root);
  return connected !== undefined && target(connected, path) !== null;
}

/** Applies the bindings of one element. */
function applyTo(el: Element, run: (index: number, el: Element) => unknown, connected: Connected): void {
  const show = el.getAttribute("data-w-show");
  if (show !== null && /^\d+$/.test(show)) setShown(el, Boolean(run(Number(show), el)));
  const text = el.getAttribute("data-w-text");
  if (text !== null && /^\d+$/.test(text)) {
    const next = toText(run(Number(text), el));
    if (el.textContent !== next) el.textContent = next;
  }
  for (const [name, index] of parseIndexed(el.getAttribute("data-w-attr"))) {
    const value = attributeValue(name, run(index, el));
    if (value === null) el.removeAttribute(name);
    else if (value !== undefined && el.getAttribute(name) !== value) el.setAttribute(name, value);
  }
  for (const [name, index] of parseIndexed(el.getAttribute("data-w-class"))) {
    el.classList.toggle(name, Boolean(run(index, el)));
  }
  if (el instanceof HTMLElement || el instanceof SVGElement) {
    for (const [name, index] of parseIndexed(el.getAttribute("data-w-style"))) {
      const value = run(index, el);
      // Through the CSSOM, which a strict `style-src` allows; the browser drops values that are not CSS.
      if (value === null || value === undefined || value === false) el.style.removeProperty(name);
      else el.style.setProperty(name, toText(value));
    }
  }
  for (const { property, path } of parseBindings(el.getAttribute("data-w-bind"))) {
    const place = target(connected, path);
    if (place === null) continue;
    const value = place[0][place[1]];
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
      el.checked = property === "checked" ? Boolean(value) : el.value === toText(value);
    } else if (
      property === "value" &&
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)
    ) {
      if (el.value !== toText(value)) el.value = toText(value);
    }
  }
}

const BOUND = "[data-w-show],[data-w-text],[data-w-attr],[data-w-class],[data-w-style],[data-w-bind]";

function connectRoot(root: Element, module: ClientModule): Connected {
  const init = parseObject(root.getAttribute("data-w-state")) ?? {};
  const state = reactive(module.state === undefined ? init : module.state(init));
  const stores: Record<string, Record<string, unknown>> = {};
  for (const [name, handle] of Object.entries(module.stores ?? {})) {
    const instance = useStore(handle);
    if (instance !== null) stores[name] = instance;
  }
  const scope = (el: Element): Scope => ({
    state,
    stores,
    el,
    cap: (path) => capture(el, root, path),
    pending: (action) => liveFor(root)?.pending(action) ?? false,
    call: (action, args) => {
      const live = liveFor(root);
      if (live === null) console.error(`[whippet] ${action}() needs a live component around this one.`);
      else live.call(action, args);
    },
  });
  const run = (index: number, el: Element, event?: Event): unknown => {
    const fn = module.fns[index];
    if (typeof fn !== "function") return undefined;
    try {
      return fn(scope(el), event);
    } catch (error) {
      console.error("[whippet] browser code failed:", error);
      return undefined;
    }
  };

  const handlers = listen(root, (el, handler, event) => {
    if ("fn" in handler) run(handler.fn, el, event);
    else scope(el).call(handler.action, handler.args);
  });
  const connected: Connected = {
    state,
    stores,
    apply: () => {
      const elements = [...root.querySelectorAll(BOUND)];
      if (root.matches(BOUND)) elements.unshift(root);
      for (const el of elements) if (ownerRoot(el) === root) applyTo(el, run, connected);
    },
    refresh: handlers.refresh,
    stop: handlers.stop,
    run,
  };

  const write = (event: Event) => {
    const el = event.target;
    if (!(el instanceof Element) || ownerRoot(el) !== root) return;
    for (const { property, path } of parseBindings(el.getAttribute("data-w-bind"))) {
      const place = target(connected, path);
      if (place === null) continue;
      if (el instanceof HTMLInputElement && el.type === "radio" && property === "value") {
        if (el.checked) place[0][place[1]] = el.value;
      } else place[0][place[1]] = boundValue(el, property);
    }
  };
  root.addEventListener("input", write);
  root.addEventListener("change", write);
  return connected;
}

/**
 * Connects every client root inside `container` whose module is registered, applies the bindings of the roots
 * already connected there again (a morph rewrote their attributes and text), and stops the effects of roots
 * that left the page. The live runtime calls it after every morph.
 *
 * @example
 * ```ts
 * morph(root, next);
 * connectAll(root);
 * ```
 */
export function connectAll(container: Element): void {
  for (const [root, connected] of roots) {
    if (!root.isConnected) {
      release(connected.apply);
      connected.stop();
      roots.delete(root);
    }
  }
  const found = [...container.querySelectorAll("[data-w-client]")];
  if (container.hasAttribute("data-w-client")) found.unshift(container);
  for (const root of found) {
    const known = roots.get(root);
    if (known !== undefined) {
      known.refresh();
      known.apply();
      continue;
    }
    const module = modules.get(root.getAttribute("data-w-client") ?? "");
    if (module === undefined) continue;
    const connected = connectRoot(root, module);
    // The effect runs `apply` again after every change it read; calling the runner re-applies at once.
    roots.set(root, { ...connected, apply: effect(connected.apply) });
  }
}

/** Runs function `index` for `element` in the module of its root, for options of a transition (decision 0351). */
function evaluate(element: Element, index: number): unknown {
  const root = ownerRoot(element);
  return root === null ? undefined : roots.get(root)?.run(index, element);
}

/**
 * Registers the compiled client modules of the page and connects their roots. The page's bundled script calls
 * it (decision 0271).
 *
 * @example
 * ```ts
 * register({ "app/components/Cart": { fns: [(scope) => scope.stores.cart?.count] } });
 * ```
 */
export function register(defined: Readonly<Record<string, ClientModule>>): void {
  for (const [id, module] of Object.entries(defined)) {
    if (!isObject(module) || !Array.isArray(module.fns)) continue;
    modules.set(id, module);
    useAnimator(module.animator, { evaluate });
  }
  connectAll(document.documentElement);
}
