/**
 * The page's keyboard shortcuts (decision 0516): those registered with `shortcut()` and those the markup lists with
 * `data-shortcut` on an element with an `on:keydown.window.<keys>` handler. One `keydown` listener on `window`
 * runs the registered ones and opens the help dialog on `?`; the markup's own run through the runtime's handlers.
 * Shared on `globalThis`, so the shortcuts script and a page's client bundle use one registry.
 */
import { isApple, matchesKeys, parseModifiers, waitsWhileTyping } from "../modifiers";
import { parseHandlers } from "../markup";
import { isTyping, shared } from "../ui/dom";
import { ariaKeys } from "./keys";

/** One shortcut: its keys (`on:` modifier names), its label in the help dialog and what it does. */
export interface ShortcutEntry {
  readonly keys: readonly string[];
  readonly label: string;
  readonly run: ((event: KeyboardEvent) => void) | null;
  /** Runs even while the visitor types in a field. */
  readonly whileTyping: boolean;
}

interface Registry {
  readonly entries: Set<ShortcutEntry>;
  installed: boolean;
  /** Opens the help dialog; set by the help module of whichever script installed the listener. */
  help: (() => void) | null;
}

/**
 * The page's registry.
 *
 * @example
 * ```ts
 * registry().entries.add(entry);
 * ```
 */
export function registry(): Registry {
  return shared<Registry>("whippet.shortcuts", () => ({ entries: new Set(), installed: false, help: null }));
}

const SYSTEM = ["ctrl", "alt", "meta"] as const;

/**
 * Whether `event` is exactly `keys`: the keys held, and no Ctrl, Alt or Meta that the combination does not name, so
 * `k` does not fire on Ctrl+K. Shift is not checked unless named, because `?` needs it on most layouts.
 *
 * @example
 * ```ts
 * matchesExactly(["mod", "k"], event);
 * ```
 */
export function matchesExactly(keys: readonly string[], event: KeyboardEvent, apple = isApple()): boolean {
  if (!matchesKeys(keys, event, apple)) return false;
  const named = new Set(
    keys.flatMap((key) => (key === "mod" ? [apple ? "meta" : "ctrl"] : key === "cmd" ? ["meta"] : [key])),
  );
  return SYSTEM.every((key) => named.has(key) || !event[`${key}Key`]);
}

/** The keys of `element`'s `keydown.window` handlers, each list one combination. */
function handlerKeys(element: Element): (readonly string[])[] {
  return parseHandlers(element.getAttribute("data-w-on")).flatMap((handler) => {
    const modifiers = parseModifiers(handler.modifiers);
    return handler.event === "keydown" && modifiers.window && modifiers.keys.length > 0 ? [modifiers.keys] : [];
  });
}

/**
 * The shortcuts the markup lists: every element with `data-shortcut` and its `keydown.window` handlers' keys.
 *
 * @example
 * ```ts
 * markupShortcuts(document); // [{ keys: ["mod", "k"], label: "Search", run: null, whileTyping: false }]
 * ```
 */
export function markupShortcuts(root: ParentNode): ShortcutEntry[] {
  return [...root.querySelectorAll("[data-shortcut]")].flatMap((element) =>
    handlerKeys(element).map((keys) => ({
      keys,
      label: element.getAttribute("data-shortcut") ?? "",
      run: null,
      whileTyping: false,
    })),
  );
}

/**
 * Gives every `data-shortcut` element its `aria-keyshortcuts`, so assistive technology announces the keys.
 *
 * @example
 * ```ts
 * describeShortcuts(document);
 * ```
 */
export function describeShortcuts(root: ParentNode, apple = isApple()): void {
  for (const element of root.querySelectorAll("[data-shortcut]")) {
    const keys = handlerKeys(element).map((combo) => ariaKeys(combo, apple));
    if (keys.length > 0 && !element.hasAttribute("aria-keyshortcuts")) {
      element.setAttribute("aria-keyshortcuts", [...new Set(keys)].join(" "));
    }
  }
}

/**
 * Adds the page's one `keydown` listener, which runs registered shortcuts and opens the help on `?`, unless the
 * page already has it.
 *
 * @example
 * ```ts
 * installShortcuts(() => openShortcutHelp());
 * ```
 */
export function installShortcuts(help: () => void): void {
  const page = registry();
  page.help ??= help;
  if (page.installed) return;
  page.installed = true;
  window.addEventListener("keydown", (event) => {
    if (event.defaultPrevented) return;
    const typing = isTyping(event.target);
    for (const entry of page.entries) {
      if (typing && !entry.whileTyping && waitsWhileTyping(entry.keys)) continue;
      if (entry.run !== null && matchesExactly(entry.keys, event)) {
        event.preventDefault();
        entry.run(event);
        return;
      }
    }
    // `?` opens the list, unless something on the page claimed it; never while typing (it is a character).
    if (event.key === "?" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const claimed = markupShortcuts(document).some(
        (entry) => entry.keys.length === 1 && entry.keys[0] === "question",
      );
      if (!claimed) page.help?.();
    }
  });
}
