/**
 * The keyboard shortcut help (decision 0516): `?` opens a modal `<dialog>` listing every shortcut of the page, the
 * registered ones and those the markup lists with `data-shortcut`, as a description list of keys and labels. It
 * closes with Escape or its button, and focus goes back to where it was.
 */
import { isApple } from "../modifiers";
import { adoptStyles, h, motion } from "../ui/dom";
import { helperLabels } from "../ui/labels";
import { keyLabels } from "./keys";
import { markupShortcuts, registry, type ShortcutEntry } from "./registry";

const CSS = `[data-w-shortcuts]{width:min(28rem,calc(100vw - 2rem));padding:1.25rem;border:0;border-radius:.75rem;background:#fff;color:#111827;box-shadow:0 10px 40px rgb(0 0 0/.25);font:inherit}
[data-w-shortcuts]::backdrop{background:rgb(0 0 0/.4)}
[data-w-shortcuts] h2{margin:0 0 1rem;font-size:1.125rem}
[data-w-shortcuts] dl{display:grid;grid-template-columns:auto 1fr;gap:.5rem 1rem;margin:0}
[data-w-shortcuts] dt{display:flex;gap:.25rem}
[data-w-shortcuts] dd{margin:0}
[data-w-shortcuts] kbd{padding:.125rem .375rem;border:1px solid #d1d5db;border-radius:.25rem;font:inherit;font-size:.875em}
[data-w-shortcuts] form{display:flex;justify-content:flex-end;margin-top:1.25rem}
[data-w-shortcuts] button{padding:.5rem 1rem;border:1px solid #d1d5db;border-radius:.375rem;background:transparent;color:inherit;font:inherit;cursor:pointer}
[data-w-shortcuts] button:focus-visible{outline:2px solid #1d4ed8;outline-offset:2px}
@media (prefers-color-scheme:dark){:root:not(.light) [data-w-shortcuts]{background:#1f2937;color:#f9fafb}}
:root.dark [data-w-shortcuts]{background:#1f2937;color:#f9fafb}`;

/**
 * Every shortcut of the page once, registered ones first, plus `?` itself.
 *
 * @example
 * ```ts
 * pageShortcuts(); // [{ keys: ["mod", "k"], label: "Search", ... }, ...]
 * ```
 */
export function pageShortcuts(): ShortcutEntry[] {
  const seen = new Set<string>();
  const all = [...registry().entries, ...markupShortcuts(document)].filter((entry) => {
    const key = `${entry.keys.join(".")}|${entry.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return entry.label !== "";
  });
  return [...all, { keys: ["question"], label: helperLabels().shortcuts, run: null, whileTyping: false }];
}

/**
 * Opens the help dialog, unless it is open already.
 *
 * @example
 * ```ts
 * openShortcutHelp();
 * ```
 */
export function openShortcutHelp(): void {
  if (document.querySelector("dialog[data-w-shortcuts]") !== null) return;
  adoptStyles("whippet.shortcuts.css", CSS);
  const words = helperLabels();
  const apple = isApple();
  const rows = pageShortcuts().flatMap((entry) => [
    h(
      "dt",
      {},
      keyLabels(entry.keys, apple).map((label) => h("kbd", {}, [label])),
    ),
    h("dd", {}, [entry.label]),
  ]);
  const close = h("button", { type: "submit" }, [words.close]);
  const dialog = h("dialog", { "data-w-shortcuts": "", "aria-labelledby": "w-shortcuts-title" }, [
    h("h2", { id: "w-shortcuts-title" }, [words.shortcuts]),
    h("dl", {}, rows),
    h("form", { method: "dialog" }, [close]),
  ]);
  const opener = document.activeElement;
  document.body.append(dialog);
  dialog.showModal();
  close.focus();
  void motion(dialog, "in");
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    },
    { once: true },
  );
}
