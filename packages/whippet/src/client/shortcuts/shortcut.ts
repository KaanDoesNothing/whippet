/**
 * `shortcut()` from `whippet-lang/client` (decision 0516): registers a keyboard shortcut from a plain script or a
 * module, with a label for the `?` help dialog. Templates list theirs in the markup instead, with
 * `data-shortcut="Label"` on the element whose `on:keydown.window.mod.k` handler runs it. On the server it does
 * nothing.
 */
import { openShortcutHelp } from "./help";
import { comboKeys } from "./keys";
import { installShortcuts, registry, type ShortcutEntry } from "./registry";

/**
 * Options of {@link shortcut}.
 *
 * @example
 * ```ts
 * const options: ShortcutOptions = { whileTyping: true };
 * ```
 */
export interface ShortcutOptions {
  /**
   * Runs even while the visitor types in a field. Combinations with `mod`, `ctrl`, `alt` or `meta` always run;
   * single keys such as `/` wait unless this is `true`.
   */
  readonly whileTyping?: boolean;
}

/**
 * Runs `run` when the keys are pressed anywhere on the page and lists the shortcut in the `?` help dialog. `keys`
 * uses the names of `on:` modifiers joined with dots: `"mod.k"` (Ctrl+K, or Cmd+K on Apple platforms), `"slash"`,
 * `"g"`, `"shift.arrow-up"`. Returns a function that removes it.
 *
 * @example
 * ```ts
 * import { shortcut } from "whippet-lang/client";
 *
 * shortcut("slash", "Search", () => document.querySelector<HTMLInputElement>("#search")?.focus());
 * ```
 */
export function shortcut(
  keys: string,
  label: string,
  run: (event: KeyboardEvent) => void,
  options: ShortcutOptions = {},
): () => void {
  if (typeof window === "undefined") return () => undefined;
  const parsed = comboKeys(keys);
  if (parsed.length === 0)
    throw new TypeError(`shortcut: "${keys}" names no key. Write keys such as "mod.k" or "slash".`);
  const entry: ShortcutEntry = { keys: parsed, label, run, whileTyping: options.whileTyping === true };
  registry().entries.add(entry);
  installShortcuts(openShortcutHelp);
  return () => {
    registry().entries.delete(entry);
  };
}
