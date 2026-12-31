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
import { animator, useAnimator } from "./animate/hooks";
import { setShown } from "./dialog";
import { boundValue } from "./fields";
import { listen, ownerRoot, runsIn } from "./handlers";
import { morph, morphRange } from "./morph";
import { attributeValue, parseBindings, parseHandlers, parseIndexed, parseObject } from "./markup";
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
  /**
   * Runs once when a root connects, before its bindings first apply; returns what stops it. Compiled `fetch` lines
   * use it (decision 0504), with the runtime's own `effect` and `release`, so the page has one signals instance.
   */
  readonly setup?: (root: RootApi) => (() => void) | undefined;
  /**
   * Renders the root's client blocks (decision 0501) and returns whether any exists. Compiled modules with a block
   * bring it from `whippet:template`, so the runtime itself carries no block code (decision 0505).
   */
  readonly blocks?: (host: BlockHost) => boolean;
}

/**
 * What {@link ClientModule.blocks} receives: the root, its functions, and the runtime's morph and animator.
 *
 * @example
 * ```ts
 * module.blocks?.({ root, run, owns: (el) => ownerRoot(el) === root, morph, morphRange, animator });
 * ```
 */
export interface BlockHost {
  readonly root: Element;
  run(index: number, el: Element): unknown;
  /** Whether `el` belongs to this root, not to a nested one. */
  owns(el: Element): boolean;
  readonly morph: typeof morph;
  /** Morphs the children between two comments: a block that shares its element (decision 0593). */
  readonly morphRange: typeof morphRange;
  readonly animator: typeof animator;
}

/**
 * What {@link ClientModule.setup} receives for one client root.
 *
 * @example
 * ```ts
 * const setup = (r: RootApi) => {
 *   const runner = r.effect(() => console.log(r.run(0, r.root)));
 *   return () => r.release(runner);
 * };
 * ```
 */
export interface RootApi {
  readonly root: Element;
  readonly state: Record<string, unknown>;
  run(index: number, el: Element): unknown;
  effect(fn: () => void): () => void;
  release(runner: () => void): void;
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
  /** With `args`, whether a call of `action` whose arguments start with them waits (decision 0531). */
  pending(action?: string, args?: readonly unknown[]): boolean;
  /** `modifiers` are the handler's, for the helpers (decision 0530). */
  call(action: string, args: readonly unknown[], modifiers?: readonly string[]): void;
  /** Sends a bubbling event from the component's root, for handlers on its call (decision 0671). */
  dispatch(event: string, detail?: unknown): void;
}

/** The actions of the live component around a client root. */
export interface LiveLink {
  call(action: string, args: readonly unknown[], modifiers?: readonly string[]): void;
  pending(action?: string, args?: readonly unknown[]): boolean;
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
    // A clicked checkbox no longer follows its attribute; an optimistic `checked` must roll back too (0531).
    if (name === "checked" && el instanceof HTMLInputElement) el.checked = value !== null;
    // `indeterminate` exists only as a property; the attribute drives it (decision 0677).
    if (name === "indeterminate" && el instanceof HTMLInputElement) el.indeterminate = value !== null;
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

/**
 * `bind:prop` on a call whose callee is a client component (decision 0671): the callee's state named like the prop
 * follows the bound value, so a change on the caller's side reaches it as its own event reaches the caller.
 */
function pushBound(el: Element, root: Element, connected: Connected): void {
  const callee = el.closest("[data-w-client]");
  if (callee === null || callee === root) return;
  for (const handler of parseHandlers(el.getAttribute("data-w-on"))) {
    if (!("bind" in handler) || runsIn(el, handler) !== root) continue;
    const place = target(connected, handler.bind);
    if (place === null) continue;
    // Read first, so the root's effect follows the value even while the callee is not connected yet.
    const value = place[0][place[1]];
    const other = roots.get(callee);
    const prop = handler.event.slice(0, -"change".length);
    if (other !== undefined && Object.hasOwn(other.state, prop) && other.state[prop] !== value)
      other.state[prop] = value;
  }
}

/**
 * The `data-w-state` text of each root when the server last rendered it, to notice what a live update changed. The
 * text, not the parsed object: the parsed object becomes the root's reactive state and changes with it, so comparing
 * against it would take every value the visitor changed for one the server changed (decision 0683).
 */
const served = new WeakMap<Element, string>();

/**
 * After a live update: state whose value the server now renders differently takes the new value, so a prop a live
 * component passes again (an open dialog, a chosen value) reaches the client component (decision 0671).
 */
function syncState(root: Element, connected: Connected): void {
  const text = root.getAttribute("data-w-state") ?? "";
  const before = served.get(root) ?? "";
  if (text === before) return;
  served.set(root, text);
  const next = parseObject(text) ?? {};
  const last = parseObject(before) ?? {};
  for (const [name, value] of Object.entries(next)) {
    if (Object.hasOwn(connected.state, name) && JSON.stringify(value) !== JSON.stringify(last[name])) {
      connected.state[name] = value;
    }
  }
}

function connectRoot(root: Element, module: ClientModule): Connected {
  const text = root.getAttribute("data-w-state") ?? "";
  served.set(root, text);
  const init = parseObject(text) ?? {};
  const state = reactive(module.state === undefined ? init : module.state(init));
  const stores: Record<string, Record<string, unknown>> = {};
  for (const [name, handle] of Object.entries(module.stores ?? {})) {
    const instance = useStore(handle);
    if (instance !== null) stores[name] = instance;
  }
  const scope = (el: Element, carried?: Readonly<Record<string, unknown>>): Scope => ({
    state,
    stores,
    el,
    cap: (path) => (carried !== undefined && Object.hasOwn(carried, path) ? carried[path] : capture(el, root, path)),
    pending: (action, args) => liveFor(root)?.pending(action, args) ?? false,
    call: (action, args, modifiers) => {
      const live = liveFor(root);
      if (live === null) console.error(`[whippet] ${action}() needs a live component around this one.`);
      else live.call(action, args, modifiers);
    },
    dispatch: (name, detail) => root.dispatchEvent(new CustomEvent(name, { detail, bubbles: true })),
  });
  const run = (index: number, el: Element, event?: Event, carried?: Readonly<Record<string, unknown>>): unknown => {
    const fn = module.fns[index];
    if (typeof fn !== "function") return undefined;
    try {
      return fn(scope(el, carried), event);
    } catch (error) {
      console.error("[whippet] browser code failed:", error);
      return undefined;
    }
  };

  const handlers = listen(root, (el, handler, event) => {
    if ("fn" in handler) run(handler.fn, el, event, handler.cap);
    else if ("bind" in handler) {
      // A binding on a component call (decision 0671): the callee's event carries the new value.
      const place = target(connected, handler.bind);
      if (place !== null && event instanceof CustomEvent) place[0][place[1]] = event.detail;
    } else scope(el).call(handler.action, handler.args, handler.modifiers);
  });
  const connected: Connected = {
    state,
    stores,
    apply: () => {
      // Client blocks first (decision 0501): the elements they render get their bindings below, in the same run.
      if (module.blocks?.({ root, run, owns: (el) => ownerRoot(el) === root, morph, morphRange, animator }) === true) {
        handlers.refresh();
      }
      const elements = [...root.querySelectorAll(BOUND)];
      if (root.matches(BOUND)) elements.unshift(root);
      for (const el of elements) if (ownerRoot(el) === root) applyTo(el, run, connected);
      for (const el of root.querySelectorAll("[data-w-on]")) pushBound(el, root, connected);
    },
    refresh: handlers.refresh,
    stop: () => {
      handlers.stop();
      stopSetup?.();
    },
    run,
  };
  // Fetch lines put their results into the state before the bindings first read it (decision 0504).
  const stopSetup = module.setup?.({ root, state, run: (index, el) => run(index, el), effect, release });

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
      syncState(root, known);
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
