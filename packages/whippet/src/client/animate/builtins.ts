/**
 * The keyframes of the built-in transitions (decision 0350), from the hidden state to the element as it is shown.
 * Entering plays them forwards, leaving backwards. `read` gives the element's computed style, so a transition ends
 * exactly where the page's own CSS puts the element (its opacity, transform and size), and nothing is written to
 * its `style` attribute.
 */
import type { BuiltIn } from "./spec";

/** Reads one computed CSS property of the element, as `getComputedStyle(el).getPropertyValue` does. */
export type ReadStyle = (property: string) => string;

/** A length option: a number is pixels, a string is used as written (`"1rem"`, `"50%"`). */
function length(value: unknown, fallback: string): string {
  if (typeof value === "number" && Number.isFinite(value)) return `${String(value)}px`;
  return typeof value === "string" && value.trim() !== "" ? value : fallback;
}

/** A number option between 0 and 1, or `fallback`. */
function fraction(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

/** The element's own transform, so a built-in adds to it instead of replacing it. */
function ownTransform(read: ReadStyle): string {
  const transform = read("transform");
  return transform === "" || transform === "none" ? "" : `${transform} `;
}

function opacityFrames(read: ReadStyle, start: number): [Keyframe, Keyframe] {
  const shown = read("opacity") || "1";
  return [{ opacity: String(start * Number(shown)) }, { opacity: shown }];
}

const SIDES = {
  y: [
    "height",
    "padding-top",
    "padding-bottom",
    "margin-top",
    "margin-bottom",
    "border-top-width",
    "border-bottom-width",
  ],
  x: [
    "width",
    "padding-left",
    "padding-right",
    "margin-left",
    "margin-right",
    "border-left-width",
    "border-right-width",
  ],
} as const;

/**
 * The keyframes of a built-in, from hidden to shown.
 *
 * - `fade`: opacity from 0.
 * - `slide`: height (or width with `axis: "x"`), padding, margin and border from 0, clipped while it runs.
 * - `scale`: from `start` (0.95) times its size and `opacity` (0).
 * - `fly`: from `x` and `y` away (`y: 8` when neither is given) and `opacity` (0).
 * - `blur`: from `amount` (5px) of blur and `opacity` (0).
 *
 * @example
 * ```ts
 * keyframesFor("fade", {}, () => "1"); // [{ opacity: "0" }, { opacity: "1" }]
 * ```
 */
export function keyframesFor(name: BuiltIn, options: Readonly<Record<string, unknown>>, read: ReadStyle): Keyframe[] {
  switch (name) {
    case "fade":
      return opacityFrames(read, 0);
    case "slide": {
      const properties = SIDES[options.axis === "x" ? "x" : "y"];
      const from: Keyframe = { overflow: "hidden" };
      const to: Keyframe = { overflow: "hidden" };
      for (const property of properties) {
        // WAAPI keyframes take camelCase names: `padding-top` is `paddingTop`.
        const key = property.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
        from[key] = "0px";
        to[key] = read(property) || "0px";
      }
      return [from, to];
    }
    case "scale": {
      const [from, to] = opacityFrames(read, fraction(options.opacity, 0));
      const own = ownTransform(read);
      const start = typeof options.start === "number" && Number.isFinite(options.start) ? options.start : 0.95;
      return [
        { ...from, transform: `${own}scale(${String(start)})` },
        { ...to, transform: own === "" ? "none" : own.trim() },
      ];
    }
    case "fly": {
      const [from, to] = opacityFrames(read, fraction(options.opacity, 0));
      const own = ownTransform(read);
      const none = options.x === undefined && options.y === undefined;
      const x = length(options.x, "0px");
      const y = length(none ? 8 : options.y, "0px");
      return [
        { ...from, transform: `${own}translate(${x}, ${y})` },
        { ...to, transform: own === "" ? "none" : own.trim() },
      ];
    }
    case "blur": {
      const [from, to] = opacityFrames(read, fraction(options.opacity, 0));
      const own = read("filter");
      const base = own === "" || own === "none" ? "" : `${own} `;
      return [
        { ...from, filter: `${base}blur(${length(options.amount, "5px")})` },
        { ...to, filter: base === "" ? "none" : own },
      ];
    }
  }
}
