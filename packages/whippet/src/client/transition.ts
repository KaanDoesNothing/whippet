/**
 * Custom transitions and the options of the built-ins (decisions 0012 and 0350), part of `whippet-lang/client`.
 * A custom transition is data, not a function: keyframes and timing, which the server writes into the page as
 * JSON and the browser plays with the Web Animations API, so no code is evaluated in the browser.
 */

/**
 * Options every built-in transition takes.
 *
 * @example
 * ```ts
 * const options: CommonTransitionOptions = { duration: 300, easing: "ease-in-out", reducedMotion: "keep" };
 * ```
 */
export interface CommonTransitionOptions {
  /** Milliseconds; 200 by default. */
  readonly duration?: number;
  /** Milliseconds before it starts; 0 by default. */
  readonly delay?: number;
  /** A CSS easing such as `"ease-in-out"` or `"cubic-bezier(0.2, 0, 0, 1)"`; an ease-out curve by default. */
  readonly easing?: string;
  /**
   * `"reduce"` (the default) makes the change instant for visitors who asked for less motion
   * (`prefers-reduced-motion`); `"keep"` plays it anyway, for effects that do not move, such as a fade.
   */
  readonly reducedMotion?: "reduce" | "keep";
}

/**
 * A length: a number of pixels, or any CSS length as text (`"1rem"`, `"50%"`).
 *
 * @example
 * ```ts
 * const away: TransitionLength = "2rem";
 * ```
 */
export type TransitionLength = number | string;

/**
 * The options of each built-in transition, for `transition:name={{ ... }}`, `in:` and `out:`.
 *
 * @example
 * ```ts
 * const options: TransitionOptions["fly"] = { y: 16, duration: 250 };
 * ```
 */
export interface TransitionOptions {
  /** Opacity from 0. */
  readonly fade: CommonTransitionOptions;
  /** Height (or width) from 0, with padding, margin and border; clipped while it runs. */
  readonly slide: CommonTransitionOptions & { readonly axis?: "x" | "y" };
  /** Size from `start` (0.95) and opacity from `opacity` (0). */
  readonly scale: CommonTransitionOptions & { readonly start?: number; readonly opacity?: number };
  /** Position from `x` and `y` away (`y: 8` when neither is given) and opacity from `opacity` (0). */
  readonly fly: CommonTransitionOptions & {
    readonly x?: TransitionLength;
    readonly y?: TransitionLength;
    readonly opacity?: number;
  };
  /** Blur from `amount` (5px) and opacity from `opacity` (0). */
  readonly blur: CommonTransitionOptions & { readonly amount?: TransitionLength; readonly opacity?: number };
}

/**
 * The options of `animate:flip`.
 *
 * @example
 * ```ts
 * const options: FlipOptions = { duration: 150 };
 * ```
 */
export interface FlipOptions {
  /** Milliseconds; by default it grows with the distance, up to 400. */
  readonly duration?: number;
  readonly delay?: number;
  readonly easing?: string;
}

/**
 * What {@link defineTransition} takes: Web Animations keyframes from the hidden state to the shown one, and timing.
 * Entering plays them forwards, leaving backwards.
 *
 * @example
 * ```ts
 * const definition: TransitionDefinition = { keyframes: [{ transform: "rotate(-3deg)", opacity: 0 }, {}] };
 * ```
 */
export interface TransitionDefinition extends CommonTransitionOptions {
  readonly keyframes: readonly Keyframe[] | PropertyIndexedKeyframes;
}

const TRANSITION: unique symbol = Symbol.for("whippet.transition");

/**
 * A custom transition, made by {@link defineTransition}; `transition:use={...}` takes only these.
 *
 * @example
 * ```ts
 * const pop: Transition = defineTransition({ keyframes: [{ transform: "scale(0.5)" }, {}] });
 * ```
 */
export type Transition = TransitionDefinition & { readonly [TRANSITION]: true };

/** Plain JSON data only, as the page receives it. */
function isJson(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJson);
  if (typeof value !== "object") return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return (proto === Object.prototype || proto === null) && Object.values(value).every(isJson);
}

function deepFreeze(value: unknown): void {
  if (typeof value !== "object" || value === null) return;
  Object.freeze(value);
  for (const item of Object.values(value)) deepFreeze(item);
}

/**
 * Declares a custom transition for `transition:use={name}` (or `in:use` and `out:use`). It is data: keyframes and
 * timing, copied and frozen, because the server shares the module between requests and writes it into the page.
 *
 * @example
 * ```ts
 * // app/transitions.ts
 * import { defineTransition } from "whippet-lang/client";
 *
 * export const swing = defineTransition({
 *   keyframes: [{ transform: "rotate(-8deg) scale(0.9)", opacity: 0 }, { transform: "none", opacity: 1 }],
 *   duration: 300,
 *   easing: "ease-out",
 * });
 * ```
 */
export function defineTransition(definition: TransitionDefinition): Transition {
  // Checked at runtime too: a plain JavaScript caller, or JSON from elsewhere, may pass anything.
  const keyframes: unknown = definition.keyframes;
  const shaped = Array.isArray(keyframes) || (typeof keyframes === "object" && keyframes !== null);
  if (!shaped || !isJson(definition)) {
    throw new TypeError("defineTransition() needs keyframes and timing as plain JSON data, without functions.");
  }
  const copy: unknown = JSON.parse(JSON.stringify(definition));
  Object.defineProperty(copy, TRANSITION, { value: true });
  deepFreeze(copy);
  // `copy` is the JSON round trip of a checked definition, with the mark added.
  return copy as Transition;
}
