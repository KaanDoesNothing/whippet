/**
 * Reads the attributes the compiler writes for transitions (decision 0351) into plain data: `data-w-transition`,
 * `data-w-in` and `data-w-out` hold `["fade"]`, `["fly", {"y":16}]`, `["fly", 3]` (function 3 of the client module
 * computes the options), `["css", "toast"]` or `["use", {...}]`; `data-w-flip` holds options or a function index.
 * Anything malformed reads as no transition, so a broken attribute never breaks the page.
 */

/** The built-in transitions; the compiler checks the same names (`BUILT_IN_TRANSITIONS`). */
export const BUILT_INS = ["fade", "slide", "scale", "fly", "blur"] as const;

/** A built-in transition's name. */
export type BuiltIn = (typeof BUILT_INS)[number];

/** Duration, delay and easing, checked. */
export interface Timing {
  readonly duration: number;
  readonly delay: number;
  readonly easing: string;
}

/** What one direction of an element plays. */
export type Spec =
  | {
      readonly kind: "builtin";
      readonly name: BuiltIn;
      readonly options: Readonly<Record<string, unknown>>;
      readonly timing: Timing;
      /** `reducedMotion: "keep"`: plays even when the visitor asked for less motion. */
      readonly keep: boolean;
    }
  | {
      readonly kind: "use";
      readonly keyframes: Keyframe[] | PropertyIndexedKeyframes;
      readonly timing: Timing;
      readonly keep: boolean;
    }
  | { readonly kind: "css"; readonly prefix: string };

/** The default duration of every built-in, in milliseconds. */
export const DEFAULT_DURATION = 200;
/** An ease-out curve (cubic), the default of every built-in and of `animate:flip`. */
export const DEFAULT_EASING = "cubic-bezier(0.33, 1, 0.68, 1)";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBuiltIn(name: unknown): name is BuiltIn {
  return BUILT_INS.some((builtIn) => builtIn === name);
}

/** A time in milliseconds, or `fallback` when it is not a finite number of zero or more. */
function milliseconds(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/**
 * The timing in `options`, with the defaults for anything missing or invalid.
 *
 * @example
 * ```ts
 * timingOf({ duration: 300 }); // { duration: 300, delay: 0, easing: "cubic-bezier(0.33, 1, 0.68, 1)" }
 * ```
 */
export function timingOf(options: Readonly<Record<string, unknown>>, duration = DEFAULT_DURATION): Timing {
  return {
    duration: milliseconds(options.duration, duration),
    delay: milliseconds(options.delay, 0),
    easing: typeof options.easing === "string" && options.easing.trim() !== "" ? options.easing : DEFAULT_EASING,
  };
}

/** Options from JSON, or from the function whose index the attribute holds. */
function optionsOf(value: unknown, evaluate: (index: number) => unknown): Record<string, unknown> {
  const found = typeof value === "number" && Number.isInteger(value) && value >= 0 ? evaluate(value) : value;
  return isRecord(found) ? found : {};
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * The transition an attribute describes, or `null` for none (or a malformed one). `evaluate` runs a function of
 * the element's client module, for options that use client state.
 *
 * @example
 * ```ts
 * parseSpec('["fly",{"y":16}]', run); // { kind: "builtin", name: "fly", options: { y: 16 }, ... }
 * parseSpec('["css","toast"]', run); // { kind: "css", prefix: "toast" }
 * ```
 */
export function parseSpec(text: string | null, evaluate: (index: number) => unknown): Spec | null {
  if (text === null) return null;
  const data = parseJson(text);
  if (!Array.isArray(data)) return null;
  const name: unknown = data[0];
  const value: unknown = data[1];
  if (name === "css") {
    return typeof value === "string" && /^-?[A-Za-z_][\w-]*$/.test(value) ? { kind: "css", prefix: value } : null;
  }
  if (name === "use") {
    if (!isRecord(value)) return null;
    const keyframes = value.keyframes;
    if (!Array.isArray(keyframes) && !isRecord(keyframes)) return null;
    // JSON written by the server from a `defineTransition` result, which checked the keyframes' shape.
    const frames = keyframes as Keyframe[] | PropertyIndexedKeyframes;
    return { kind: "use", keyframes: frames, timing: timingOf(value), keep: value.reducedMotion === "keep" };
  }
  if (!isBuiltIn(name)) return null;
  const options = optionsOf(value, evaluate);
  return { kind: "builtin", name, options, timing: timingOf(options), keep: options.reducedMotion === "keep" };
}

/** Options of `animate:flip`, checked. `duration` is `null` when it follows the distance. */
export interface FlipSpec {
  readonly duration: number | null;
  readonly delay: number;
  readonly easing: string;
}

/**
 * The options of a `data-w-flip` attribute: `{}`, JSON options, or a function index.
 *
 * @example
 * ```ts
 * parseFlip('{"duration":150}', run); // { duration: 150, delay: 0, easing: "cubic-bezier(0.33, 1, 0.68, 1)" }
 * ```
 */
export function parseFlip(text: string | null, evaluate: (index: number) => unknown): FlipSpec {
  const options = optionsOf(text === null ? null : parseJson(text), evaluate);
  const timing = timingOf(options, -1);
  return { duration: timing.duration < 0 ? null : timing.duration, delay: timing.delay, easing: timing.easing };
}

/**
 * How long `animate:flip` takes for a move of `distance` pixels when no duration is given: longer moves take
 * longer, as in Svelte (`√distance × 120` ms), capped so a long list never crawls.
 *
 * @example
 * ```ts
 * flipDuration(100); // 1200 capped to 400
 * flipDuration(4); // 240
 * ```
 */
export function flipDuration(distance: number): number {
  return Math.min(400, Math.sqrt(Math.max(0, distance)) * 120);
}
