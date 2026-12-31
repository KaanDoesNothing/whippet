/**
 * Event modifiers of `on:event.mod.mod` (brief, "Client state"): `prevent`, `stop`, `once`, `self`, `window`,
 * `debounce.300ms`, `throttle.300ms` and key names. Pure functions, so they are unit tested without a browser.
 */

/** What a list of modifiers asks for, see {@link parseModifiers}. */
export interface Modifiers {
  readonly prevent: boolean;
  readonly stop: boolean;
  readonly once: boolean;
  readonly self: boolean;
  readonly window: boolean;
  /** Milliseconds to wait for the events to stop, or `null`. */
  readonly debounce: number | null;
  /** At most one call per this many milliseconds, or `null`. */
  readonly throttle: number | null;
  /** Key names such as `enter` or `arrow-down`, and system keys such as `ctrl`; all must match. */
  readonly keys: readonly string[];
}

/** Without a time, `debounce` and `throttle` wait this long, as `on:input.debounce` does in Alpine and Livewire. */
export const DEFAULT_WAIT_MS = 250;

// Whole numbers only: modifiers are split on dots, so `1.5s` would read as `1` and `5s`.
const TIME = /^(\d+)(ms|s)$/;

/** `300ms` or `2s` in milliseconds, or `null` when `token` is no time. */
function parseTime(token: string | undefined): number | null {
  const match = token === undefined ? null : TIME.exec(token);
  if (match === null) return null;
  const amount = Number(match[1]);
  return match[2] === "s" ? amount * 1000 : amount;
}

/**
 * Reads modifiers as the compiler writes them in `data-w-on` (decision 0170). A timing may be its own token or
 * joined to the modifier before it (`debounce.300ms`, decision 0013); both read the same.
 *
 * @example
 * ```ts
 * parseModifiers(["prevent", "debounce.300ms"]); // { prevent: true, debounce: 300, ... }
 * parseModifiers(["ctrl", "enter"]).keys; // ["ctrl", "enter"]
 * ```
 */
export function parseModifiers(modifiers: readonly string[]): Modifiers {
  const tokens = modifiers.flatMap((modifier) => modifier.split("."));
  let prevent = false;
  let stop = false;
  let once = false;
  let self = false;
  let onWindow = false;
  let debounce: number | null = null;
  let throttle: number | null = null;
  const keys: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i] ?? "";
    if (token === "prevent") prevent = true;
    else if (token === "stop") stop = true;
    else if (token === "once") once = true;
    else if (token === "self") self = true;
    else if (token === "window") onWindow = true;
    // `.undo` and `.queue` are read by the helpers script (decisions 0532 and 0536), never as key names.
    else if (token === "undo" || token === "queue") continue;
    else if (token === "debounce" || token === "throttle") {
      const time = parseTime(tokens[i + 1]);
      if (time !== null) i += 1;
      if (token === "debounce") debounce = time ?? DEFAULT_WAIT_MS;
      else throttle = time ?? DEFAULT_WAIT_MS;
    } else if (token !== "" && parseTime(token) === null) keys.push(token.toLowerCase());
  }
  return { prevent, stop, once, self, window: onWindow, debounce, throttle, keys };
}

/**
 * Whether this is an Apple platform, where `mod` means Cmd rather than Ctrl (decision 0516).
 *
 * @example
 * ```ts
 * const label = isApple() ? "⌘" : "Ctrl";
 * ```
 */
export function isApple(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
}

/** System keys: a modifier naming one requires it to be held. `mod` is Cmd on Apple platforms, Ctrl elsewhere. */
const SYSTEM_KEYS: Readonly<Record<string, (event: KeyboardEventLike, apple: boolean) => boolean>> = {
  mod: (event, apple) => (apple ? event.metaKey : event.ctrlKey),
  ctrl: (event) => event.ctrlKey,
  shift: (event) => event.shiftKey,
  alt: (event) => event.altKey,
  meta: (event) => event.metaKey,
  cmd: (event) => event.metaKey,
  super: (event) => event.metaKey,
};

/** Names that differ from the kebab-cased `KeyboardEvent.key`. */
const KEY_ALIASES: Readonly<Record<string, string>> = {
  space: " ",
  spacebar: " ",
  esc: "escape",
  up: "arrow-up",
  down: "arrow-down",
  left: "arrow-left",
  right: "arrow-right",
  slash: "/",
  question: "?",
  period: ".",
  comma: ",",
  equal: "=",
  minus: "-",
};

/** The parts of a `KeyboardEvent` that key modifiers read, so tests can pass plain objects. */
export interface KeyboardEventLike {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

/** `ArrowDown` → `arrow-down`, `Enter` → `enter`, `a` → `a`. */
function kebab(key: string): string {
  return key.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
}

/**
 * Whether a keyboard event matches the key modifiers. Without key modifiers every event matches. Key names are
 * `KeyboardEvent.key` in kebab case (`enter`, `escape`, `arrow-down`, `page-up`, `a`), plus `space`, `esc` and
 * `up`/`down`/`left`/`right`. System keys (`ctrl`, `shift`, `alt`, `meta`, `cmd`) must be held; `mod` is Cmd on
 * Apple platforms and Ctrl elsewhere, so `keydown.window.mod.k` is the usual "search" combination everywhere.
 *
 * @example
 * ```ts
 * matchesKeys(["enter"], { key: "Enter", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false }); // true
 * ```
 */
export function matchesKeys(keys: readonly string[], event: KeyboardEventLike, apple = isApple()): boolean {
  const pressed = kebab(event.key);
  // With only system keys (`keydown.ctrl`), any key pressed while they are held matches.
  return keys.every((key) => {
    const system = SYSTEM_KEYS[key];
    return system === undefined ? (KEY_ALIASES[key] ?? key) === pressed : system(event, apple);
  });
}

/** Keys that make a combination nobody types into a field. */
const COMBINATION_KEYS: ReadonlySet<string> = new Set(["mod", "ctrl", "alt", "meta", "cmd", "super"]);

/**
 * Whether a shortcut's keys should wait while the visitor types (decision 0516): a single key such as `/` or `?`
 * would fire on every keystroke in a field, while a combination with `mod`, `ctrl`, `alt` or `meta` is never text.
 *
 * @example
 * ```ts
 * waitsWhileTyping(["slash"]); // true
 * waitsWhileTyping(["mod", "k"]); // false
 * ```
 */
export function waitsWhileTyping(keys: readonly string[]): boolean {
  return !keys.some((key) => COMBINATION_KEYS.has(key));
}

/** Time for {@link timed}; tests pass a fake one. */
export interface Clock {
  now(): number;
  /** Runs `run` after `ms` milliseconds and returns a function that cancels it. */
  later(run: () => void, ms: number): () => void;
}

// Arrow functions, so the browser's timers are called on the global object (a method call on `clock` would
// throw "Illegal invocation").
const REAL_CLOCK: Clock = {
  now: () => Date.now(),
  later: (run, ms) => {
    const id = setTimeout(run, ms);
    return () => {
      clearTimeout(id);
    };
  },
};

/**
 * Wraps `run` so that calls are debounced (run once, `wait` ms after the last call) or throttled (run at most once
 * every `wait` ms, the first call at once).
 *
 * @example
 * ```ts
 * const send = timed(() => submit(), { debounce: 300, throttle: null });
 * input.addEventListener("input", send);
 * ```
 */
export function timed(
  run: () => void,
  timing: Pick<Modifiers, "debounce" | "throttle">,
  clock: Clock = REAL_CLOCK,
): () => void {
  const { debounce, throttle } = timing;
  if (debounce !== null) {
    let cancel: (() => void) | null = null;
    return () => {
      cancel?.();
      cancel = clock.later(() => {
        cancel = null;
        run();
      }, debounce);
    };
  }
  if (throttle !== null) {
    let last = -Infinity;
    return () => {
      const now = clock.now();
      if (now - last < throttle) return;
      last = now;
      run();
    };
  }
  return run;
}
