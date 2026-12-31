/**
 * Key combinations as people read them (decision 0516): `["mod", "k"]` is "Ctrl K" on Windows and Linux and "⌘ K"
 * on Apple platforms, and `Control+K` or `Meta+K` for `aria-keyshortcuts`. The names are those of `on:` modifiers.
 */
import { parseModifiers } from "../modifiers";

const SHOWN: Readonly<Record<string, readonly [other: string, apple: string]>> = {
  mod: ["Ctrl", "⌘"],
  ctrl: ["Ctrl", "⌃"],
  meta: ["Meta", "⌘"],
  cmd: ["Meta", "⌘"],
  super: ["Meta", "⌘"],
  alt: ["Alt", "⌥"],
  shift: ["Shift", "⇧"],
  escape: ["Esc", "Esc"],
  esc: ["Esc", "Esc"],
  enter: ["Enter", "↵"],
  space: ["Space", "Space"],
  slash: ["/", "/"],
  question: ["?", "?"],
  period: [".", "."],
  comma: [",", ","],
  equal: ["=", "="],
  minus: ["-", "-"],
  up: ["↑", "↑"],
  down: ["↓", "↓"],
  left: ["←", "←"],
  right: ["→", "→"],
  "arrow-up": ["↑", "↑"],
  "arrow-down": ["↓", "↓"],
  "arrow-left": ["←", "←"],
  "arrow-right": ["→", "→"],
};

const ARIA: Readonly<Record<string, readonly [other: string, apple: string]>> = {
  mod: ["Control", "Meta"],
  ctrl: ["Control", "Control"],
  meta: ["Meta", "Meta"],
  cmd: ["Meta", "Meta"],
  super: ["Meta", "Meta"],
  alt: ["Alt", "Alt"],
  shift: ["Shift", "Shift"],
  escape: ["Escape", "Escape"],
  esc: ["Escape", "Escape"],
  enter: ["Enter", "Enter"],
  space: ["Space", "Space"],
  slash: ["/", "/"],
  question: ["?", "?"],
  up: ["ArrowUp", "ArrowUp"],
  down: ["ArrowDown", "ArrowDown"],
  left: ["ArrowLeft", "ArrowLeft"],
  right: ["ArrowRight", "ArrowRight"],
};

/** `arrow-down` → `ArrowDown`, `k` → `K`. */
function pascal(key: string): string {
  return key
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

/**
 * The keys of a combination as written in `on:` (`mod.k`) or in `shortcut()` (`"mod.k"`), lower case.
 *
 * @example
 * ```ts
 * comboKeys("mod.shift.k"); // ["mod", "shift", "k"]
 * ```
 */
export function comboKeys(combo: string): readonly string[] {
  return parseModifiers([combo]).keys;
}

/**
 * Each key of a combination as shown in the help dialog.
 *
 * @example
 * ```ts
 * keyLabels(["mod", "k"], false); // ["Ctrl", "K"]
 * keyLabels(["mod", "k"], true); // ["⌘", "K"]
 * ```
 */
export function keyLabels(keys: readonly string[], apple: boolean): string[] {
  return keys.map((key) => SHOWN[key]?.[apple ? 1 : 0] ?? (key.length === 1 ? key.toUpperCase() : pascal(key)));
}

/**
 * The combination for `aria-keyshortcuts`.
 *
 * @example
 * ```ts
 * ariaKeys(["mod", "k"], false); // "Control+K"
 * ```
 */
export function ariaKeys(keys: readonly string[], apple: boolean): string {
  return keys
    .map((key) => ARIA[key]?.[apple ? 1 : 0] ?? (key.length === 1 ? key.toUpperCase() : pascal(key)))
    .join("+");
}
