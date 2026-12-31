/**
 * The browser runtime's reactivity (decision 0360): signals, computed values and effects, and a deep reactive
 * proxy for client state and stores. It replaces Alpine's reactivity with the same behaviour the runtime relied on:
 * an effect runs at once, tracks what it reads, runs again in a microtask after any of it changed, and its runner
 * runs it again at once when called.
 *
 * How it stays glitch-free: a change bumps the version of what changed and marks the effects that may depend on
 * it; nothing is recomputed then. When the marked effects run (in a microtask, or at the end of {@link batch}),
 * each first pulls the current version of every value it read, recomputing stale computed values in the order
 * they were read, and runs only when one of them really changed. An effect therefore never sees half of an update,
 * and a computed value that came out equal stops the update there.
 */

/** Something an observer can read: a signal, a computed value, or one property of a reactive object. */
interface Source {
  /** Bumped on every change, so an observer can tell whether what it read is still current. */
  version: number;
  readonly observers: Set<Observer>;
}

/** Something that reads sources: a computed value or an effect. */
interface Observer {
  /** Each source read during the last run, with the version it had then, in the order read. */
  deps: Map<Source, number>;
  /** One of its sources changed. */
  stale(): void;
}

interface ComputedNode<T> extends Source, Observer {
  readonly fn: () => T;
  value: T | undefined;
  /** What `fn` threw on its last run, thrown again to every reader. */
  error: Error | null;
  /** The {@link changes} count when it was last brought up to date; equal means nothing changed since. */
  checked: number;
  /** The {@link changes} count it last passed `stale()` on at, so a change reaches each observer once. */
  told: number;
  computing: boolean;
}

interface EffectNode extends Observer {
  readonly fn: () => unknown;
  cleanup: (() => void) | null;
  queued: boolean;
  disposed: boolean;
}

/** The observer whose run is reading sources right now, if any. */
let current: Observer | null = null;
/** Counts every change; a computed value checked at the same count needs no work. */
let changes = 0;
let batchDepth = 0;
let flushScheduled = false;
const queue = new Set<EffectNode>();
const computedNodes = new WeakSet<object>();
const effectNodes = new WeakMap<() => void, EffectNode>();

const isComputed = (node: object): node is ComputedNode<unknown> => computedNodes.has(node);

/** An effect always listens to its sources; a computed value only while something listens to it (no leaks). */
function isLive(observer: Observer): boolean {
  return !isComputed(observer) || observer.observers.size > 0;
}

function link(source: Source, observer: Observer): void {
  if (source.observers.has(observer)) return;
  source.observers.add(observer);
  // A computed value that gains its first observer starts listening to its own sources.
  if (isComputed(source) && source.observers.size === 1) for (const dep of source.deps.keys()) link(dep, source);
}

function unlink(source: Source, observer: Observer): void {
  if (!source.observers.delete(observer)) return;
  // Nobody reads it any more: its sources let go of it, so an unused computed value can be collected.
  if (isComputed(source) && source.observers.size === 0) for (const dep of source.deps.keys()) unlink(dep, source);
}

/** Records that the running observer read `source`. */
function track(source: Source): void {
  const observer = current;
  if (observer === null) return;
  observer.deps.set(source, source.version);
  if (isLive(observer)) link(source, observer);
}

/** Lets go of every source `observer` read, before it runs again or for good. */
function forget(observer: Observer): void {
  if (isLive(observer)) for (const source of observer.deps.keys()) unlink(source, observer);
  observer.deps = new Map();
}

/** Marks what depends on `source` after it changed, and schedules the effects. */
function changed(source: Source): void {
  source.version += 1;
  changes += 1;
  // A copy: an observer may stop listening while it is told.
  for (const observer of [...source.observers]) observer.stale();
  schedule();
}

/** Whether any source `observer` read has changed since, bringing computed sources up to date on the way. */
function outdated(observer: Observer): boolean {
  for (const [source, version] of observer.deps) {
    if (isComputed(source)) refresh(source);
    if (source.version !== version) return true;
  }
  return false;
}

function refresh(node: ComputedNode<unknown>): void {
  if (node.computing)
    throw new Error("A computed value depends on itself. Read other state in it, not its own result.");
  if (node.checked === changes) return;
  node.checked = changes;
  if (node.version > 0 && !outdated(node)) return;
  node.computing = true;
  const previous = current;
  forget(node);
  current = node;
  try {
    const value = node.fn();
    if (node.version === 0 || node.error !== null || !Object.is(value, node.value)) {
      node.value = value;
      node.error = null;
      node.version += 1;
    }
  } catch (error) {
    node.error = asError(error);
    node.version += 1;
  } finally {
    current = previous;
    node.computing = false;
  }
}

/** `thrown` as an Error, for code that threw something else. */
const asError = (thrown: unknown): Error => (thrown instanceof Error ? thrown : new Error(String(thrown)));

function runEffect(node: EffectNode): void {
  const cleanup = node.cleanup;
  node.cleanup = null;
  cleanup?.();
  forget(node);
  const previous = current;
  current = node;
  try {
    const result = node.fn();
    if (typeof result === "function") node.cleanup = result as () => void; // A function result is its cleanup.
  } finally {
    current = previous;
  }
}

/** Runs the queued effects whose sources really changed, until none is left. */
function flush(): void {
  flushScheduled = false;
  let first: Error | null = null;
  let rounds = 0;
  while (queue.size > 0) {
    // An effect that keeps changing what another one reads would never end; stop and say so.
    if (++rounds > 100) {
      queue.clear();
      throw new Error(
        "Effects kept changing each other's values for 100 rounds. Stop one from setting what another sets.",
      );
    }
    const effects = [...queue];
    queue.clear();
    for (const node of effects) {
      node.queued = false;
      if (node.disposed) continue;
      try {
        if (outdated(node)) runEffect(node);
      } catch (error) {
        // One failing effect must not stop the others; the first error is thrown once they ran.
        first ??= asError(error);
      }
    }
  }
  if (first !== null) throw first;
}

function schedule(): void {
  if (batchDepth > 0 || flushScheduled || queue.size === 0) return;
  flushScheduled = true;
  queueMicrotask(() => {
    if (flushScheduled) flush();
  });
}

/**
 * A value that effects and computed values track.
 *
 * @example
 * ```ts
 * const count = signal(0);
 * count.value += 1;
 * ```
 */
export interface Signal<T> {
  value: T;
  /** The value, without tracking it. */
  peek(): T;
}

/**
 * A value effects track: reading `.value` inside an effect or computed value makes it depend on it, and writing a
 * different value (by `Object.is`) schedules what depends on it.
 *
 * @example
 * ```ts
 * const name = signal("Ada");
 * effect(() => console.log(name.value));
 * name.value = "Grace"; // logs "Grace" in a microtask
 * ```
 */
export function signal<T>(initial: T): Signal<T> {
  let value = initial;
  const source: Source = { version: 0, observers: new Set() };
  return {
    get value() {
      track(source);
      return value;
    },
    set value(next) {
      if (Object.is(next, value)) return;
      value = next;
      changed(source);
    },
    peek: () => value,
  };
}

/**
 * A value derived from others, computed when read and cached until one of them changes. An effect that reads it
 * runs again only when its result changes.
 *
 * @example
 * ```ts
 * const items = signal([1, 2, 3]);
 * const total = computed(() => items.value.reduce((sum, item) => sum + item, 0));
 * total.value; // 6
 * ```
 */
export function computed<T>(fn: () => T): { readonly value: T; peek(): T } {
  const node: ComputedNode<T> = {
    version: 0,
    observers: new Set(),
    deps: new Map(),
    fn,
    value: undefined,
    error: null,
    checked: -1,
    told: -1,
    computing: false,
    stale() {
      if (node.told === changes) return;
      node.told = changes;
      for (const observer of [...node.observers]) observer.stale();
    },
  };
  computedNodes.add(node);
  const read = (): T => {
    refresh(node);
    if (node.error !== null) throw node.error;
    // Set by the first refresh, which ran `fn` without throwing.
    return node.value as T;
  };
  return {
    get value() {
      const value = read();
      track(node);
      return value;
    },
    peek: () => untracked(read),
  };
}

/**
 * Runs `callback` now, and again after any value it read changed: in a microtask, together with every other
 * change made meanwhile, or at the end of {@link batch}. A function it returns runs before the next run and on
 * {@link release}. Returns a runner that runs it again at once (tracking afresh), which {@link release} stops.
 *
 * @example
 * ```ts
 * const state = reactive({ open: false });
 * const run = effect(() => {
 *   panel.hidden = !state.open;
 * });
 * state.open = true; // the panel shows in a microtask
 * run(); // runs it now
 * ```
 */
export function effect(callback: () => unknown): () => void {
  const node: EffectNode = {
    deps: new Map(),
    fn: callback,
    cleanup: null,
    queued: false,
    disposed: false,
    stale() {
      // An effect that changes what it read itself is not run again for it.
      if (node.queued || node.disposed || current === node) return;
      node.queued = true;
      queue.add(node);
    },
  };
  const run = () => {
    if (!node.disposed) runEffect(node);
  };
  effectNodes.set(run, node);
  runEffect(node);
  return run;
}

/**
 * Stops an effect for good: it runs its cleanup, never runs again, and lets go of what it read.
 *
 * @example
 * ```ts
 * const run = effect(() => console.log(state.count));
 * release(run);
 * ```
 */
export function release(run: () => void): void {
  const node = effectNodes.get(run);
  if (node === undefined || node.disposed) return;
  node.disposed = true;
  queue.delete(node);
  const cleanup = node.cleanup;
  node.cleanup = null;
  forget(node);
  cleanup?.();
}

/**
 * Runs `fn`, then at once the effects its changes made stale, instead of in a microtask. Nested batches run them
 * when the outermost one ends.
 *
 * @example
 * ```ts
 * batch(() => {
 *   first.value = "Ada";
 *   last.value = "Lovelace";
 * }); // effects reading both ran once, before this line
 * ```
 */
export function batch<T>(fn: () => T): T {
  batchDepth += 1;
  try {
    return fn();
  } finally {
    batchDepth -= 1;
    if (batchDepth === 0) flush();
  }
}

/**
 * Runs `fn` without tracking what it reads.
 *
 * @example
 * ```ts
 * effect(() => console.log(a.value, untracked(() => b.value))); // runs again for `a` only
 * ```
 */
export function untracked<T>(fn: () => T): T {
  const previous = current;
  current = null;
  try {
    return fn();
  } finally {
    current = previous;
  }
}

// Deep reactive objects.

/** The sources of one raw object's properties, by key, created on first tracked read. */
const propertySources = new WeakMap<object, Map<PropertyKey, Source>>();
const proxies = new WeakMap<object, object>();
const raws = new WeakMap<object, object>();
/** Stands for "the set of keys" of an object: `Object.keys`, `for...in`, `JSON.stringify`. */
const KEYS = Symbol("keys");

function sourceFor(target: object, key: PropertyKey): Source {
  let sources = propertySources.get(target);
  if (sources === undefined) {
    sources = new Map();
    propertySources.set(target, sources);
  }
  let source = sources.get(key);
  if (source === undefined) {
    source = { version: 0, observers: new Set() };
    sources.set(key, source);
  }
  return source;
}

function trackKey(target: object, key: PropertyKey): void {
  if (current !== null) track(sourceFor(target, key));
}

function trigger(target: object, key: PropertyKey): void {
  const source = propertySources.get(target)?.get(key);
  if (source !== undefined) changed(source);
}

/** Plain objects and arrays become reactive; class instances, Maps, Dates and frozen objects stay as they are. */
function isReactable(value: unknown): value is object {
  if (typeof value !== "object" || value === null || !Object.isExtensible(value)) return false;
  if (Array.isArray(value)) return true;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

const isIndex = (key: PropertyKey): key is string => typeof key === "string" && /^(0|[1-9]\d*)$/.test(key);

/** After an array's length changed: whatever read its length, its keys, or an index it no longer has. */
function lengthChanged(target: unknown[], before: number): void {
  trigger(target, "length");
  trigger(target, KEYS);
  if (target.length >= before) return;
  for (const [key, source] of propertySources.get(target) ?? []) {
    if (isIndex(key) && Number(key) >= target.length) changed(source);
  }
}

/** Array methods that change it: they read its length too, which must not make the caller depend on it. */
const MUTATORS = ["push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin"] as const;
/** Array methods that compare by identity: they also find a raw object when given its proxy, and the other way. */
const SEARCHES = ["includes", "indexOf", "lastIndexOf"] as const;

const arrayMethods = new Map<PropertyKey, (this: unknown[], ...args: unknown[]) => unknown>();
for (const name of [...MUTATORS, ...SEARCHES]) {
  const original: unknown = Reflect.get(Array.prototype, name);
  if (typeof original !== "function") continue;
  const search = (SEARCHES as readonly string[]).includes(name); // Widened only to look a name up.
  arrayMethods.set(name, function (...args) {
    // Through the proxy (`this`), so reads and writes are tracked and triggered as usual.
    if (!search) return untracked((): unknown => Reflect.apply(original, this, args));
    const found: unknown = Reflect.apply(original, this, args);
    if (found !== -1 && found !== false) return found;
    return Reflect.apply(original, toRaw(this), args.map(toRaw));
  });
}

const handler: ProxyHandler<object> = {
  get(target, key, receiver) {
    const method = Array.isArray(target) ? arrayMethods.get(key) : undefined;
    if (method !== undefined) return method;
    const value: unknown = Reflect.get(target, key, receiver);
    // Built-in symbols (`Symbol.iterator`, ...) are not data.
    if (typeof key !== "symbol") trackKey(target, key);
    return reactive(value);
  },
  set(target, key, value, receiver) {
    const had = Object.hasOwn(target, key);
    const before: unknown = Reflect.get(target, key);
    const length = Array.isArray(target) ? target.length : 0;
    const ok = Reflect.set(target, key, toRaw(value), receiver);
    if (!ok) return false;
    if (!had) trigger(target, KEYS);
    if (!had || !Object.is(before, toRaw(value))) trigger(target, key);
    if (Array.isArray(target) && target.length !== length) lengthChanged(target, length);
    return true;
  },
  deleteProperty(target, key) {
    const had = Object.hasOwn(target, key);
    const ok = Reflect.deleteProperty(target, key);
    if (ok && had) {
      trigger(target, key);
      trigger(target, KEYS);
    }
    return ok;
  },
  has(target, key) {
    // Adding or deleting `key` changes its own source too.
    if (typeof key !== "symbol") trackKey(target, key);
    return Reflect.has(target, key);
  },
  ownKeys(target) {
    trackKey(target, Array.isArray(target) ? "length" : KEYS);
    return Reflect.ownKeys(target);
  },
};

/**
 * A deep reactive view of `value`: effects that read any property of it, however deep, run again when that
 * property changes. Arrays track their methods (`push`, `splice`, ...), `Object.keys` and `JSON.stringify` track
 * added and removed keys. Plain objects and arrays are wrapped; other values (Maps, Dates, class instances, frozen
 * objects) are returned as they are and only assigning them is tracked. The same object always gets the same
 * proxy, and values written into it are stored raw.
 *
 * @example
 * ```ts
 * const state = reactive({ todos: [{ done: false }] });
 * effect(() => console.log(state.todos.filter((todo) => !todo.done).length));
 * state.todos.push({ done: false }); // logs 2 in a microtask
 * ```
 */
export function reactive<T>(value: T): T {
  if (!isReactable(value) || raws.has(value)) return value;
  let proxy = proxies.get(value);
  if (proxy === undefined) {
    proxy = new Proxy(value, handler);
    proxies.set(value, proxy);
    raws.set(proxy, value);
  }
  // The proxy stands for `value` with the same shape.
  return proxy as T;
}

/**
 * The plain object behind a {@link reactive} proxy, or `value` itself.
 *
 * @example
 * ```ts
 * const raw = { a: 1 };
 * toRaw(reactive(raw)) === raw; // true
 * ```
 */
export function toRaw<T>(value: T): T {
  // Only proxies made by `reactive` are keys of `raws`, and each maps to the object of the same shape.
  return typeof value === "object" && value !== null ? ((raws.get(value) as T | undefined) ?? value) : value;
}
