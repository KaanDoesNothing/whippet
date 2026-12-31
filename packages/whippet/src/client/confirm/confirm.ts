/**
 * `confirm()` from `whippet-lang/client` (decision 0514): asks a question in a real modal `<dialog>` and resolves
 * to the answer, in place of the browser's `window.confirm`, which blocks the page and cannot be styled or
 * translated. The dialog opens with `showModal()`, so the rest of the page is inert and Escape cancels; focus goes
 * to the safe answer and back to the element that had it once the dialog closes. Buttons sit in a
 * `<form method="dialog">`, so no inline script is needed under a strict CSP.
 */
import { adoptStyles, h, motion } from "../ui/dom";
import { helperLabels } from "../ui/labels";

/**
 * Options of {@link confirm}.
 *
 * @example
 * ```ts
 * const options: ConfirmOptions = { confirmLabel: "Delete", tone: "danger" };
 * ```
 */
export interface ConfirmOptions {
  /** A heading above the message, which also names the dialog. Default: none; the message names it. */
  readonly title?: string;
  /** Default: "OK" in the page's language. */
  readonly confirmLabel?: string;
  /** Default: "Cancel" in the page's language. */
  readonly cancelLabel?: string;
  /** `"danger"` colours the confirm button for destructive actions. Default `"default"`. */
  readonly tone?: "default" | "danger";
}

const CSS = `[data-w-confirm]{max-width:min(28rem,calc(100vw - 2rem));padding:1.25rem;border:0;border-radius:.75rem;background:#fff;color:#111827;box-shadow:0 10px 40px rgb(0 0 0/.25);font:inherit}
[data-w-confirm]::backdrop{background:rgb(0 0 0/.4)}
[data-w-confirm] h2{margin:0 0 .5rem;font-size:1.125rem}
[data-w-confirm] p{margin:0}
[data-w-confirm] form{display:flex;justify-content:flex-end;gap:.5rem;margin-top:1.25rem}
[data-w-confirm] button{padding:.5rem 1rem;border:1px solid #d1d5db;border-radius:.375rem;background:#fff;color:inherit;font:inherit;cursor:pointer}
[data-w-confirm] button[value=confirm]{border-color:#1d4ed8;background:#1d4ed8;color:#fff}
[data-w-confirm=danger] button[value=confirm]{border-color:#b91c1c;background:#b91c1c}
[data-w-confirm] button:focus-visible{outline:2px solid #1d4ed8;outline-offset:2px}
@media (prefers-color-scheme:dark){:root:not(.light) [data-w-confirm],:root:not(.light) [data-w-confirm] button[value=cancel]{background:#1f2937;color:#f9fafb}}
:root.dark [data-w-confirm],:root.dark [data-w-confirm] button[value=cancel]{background:#1f2937;color:#f9fafb}`;

let count = 0;

/**
 * Asks `message` in a modal dialog and resolves to `true` for the confirm button, `false` for cancel or Escape.
 * On the server it resolves to `false`.
 *
 * @example
 * ```whip
 * @import { confirm } from "whippet-lang/client"
 *
 * button(type="button" on:click={if (await confirm("Delete this note?", { confirmLabel: "Delete", tone: "danger" })) remove(note.id)}) Delete
 * ```
 */
export function confirm(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(false);
  adoptStyles("whippet.confirm.css", CSS);
  const words = helperLabels();
  count += 1;
  const id = `w-confirm-${String(count)}`;
  const heading = options.title === undefined ? [] : [h("h2", { id: `${id}-title` }, [options.title])];
  const cancel = h("button", { type: "submit", value: "cancel" }, [options.cancelLabel ?? words.cancel]);
  const dialog = h(
    "dialog",
    {
      "data-w-confirm": options.tone ?? "default",
      "aria-labelledby": options.title === undefined ? `${id}-message` : `${id}-title`,
      ...(options.title === undefined ? {} : { "aria-describedby": `${id}-message` }),
    },
    [
      ...heading,
      h("p", { id: `${id}-message` }, [message]),
      h("form", { method: "dialog" }, [
        cancel,
        h("button", { type: "submit", value: "confirm" }, [options.confirmLabel ?? words.confirm]),
      ]),
    ],
  );
  const opener = document.activeElement;
  document.body.append(dialog);
  dialog.showModal();
  // The safe answer has the focus, so Enter right after a click never confirms by accident.
  cancel.focus();
  void motion(dialog, "in");
  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        resolve(dialog.returnValue === "confirm");
        dialog.remove();
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      },
      { once: true },
    );
  });
}
