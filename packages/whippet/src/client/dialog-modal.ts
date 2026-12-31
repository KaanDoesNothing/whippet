/**
 * Modal dialogs, a lazy chunk of the runtime (decisions 0273 and 0612): a `<dialog data-w-modal>` opens when it is
 * inserted, and focus goes back to the element that had it when the dialog opened, once the dialog is closed or
 * removed. Tab and Shift+Tab wrap around inside the dialog instead of leaving it for the browser's own controls
 * (decision 0323).
 *
 * The core (`./dialog.ts`) opens modals itself, so `show` stays synchronous, and loads this file once a page has a
 * modal. It passes its state in, because a chunk imports nothing the core keeps state in.
 */
import type { ModalState } from "./dialog";

function returnFocus(state: ModalState, dialog: HTMLDialogElement): void {
  const opener = state.openers.get(dialog);
  state.openers.delete(dialog);
  const active = document.activeElement;
  // Only when focus is lost (on the body) or still in the dialog: never take it from where the visitor moved it.
  const lost = active === null || active === document.body || dialog.contains(active);
  if (lost && opener instanceof HTMLElement && opener.isConnected) opener.focus();
}

/** Opens inserted modals and gives focus back for removed ones. */
function scan(root: Document, state: ModalState): void {
  for (const dialog of [...state.openers.keys()]) if (!dialog.isConnected) returnFocus(state, dialog);
  state.openInserted(root);
}

/** What Tab can reach; anything else, or hidden, disabled or `tabindex="-1"`, is skipped. */
const TABBABLE = "a[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex], [contenteditable]";

/** The open modal on top, the one the keyboard is in. */
function topModal(state: ModalState): HTMLDialogElement | null {
  let top: HTMLDialogElement | null = null;
  for (const dialog of state.openers.keys()) if (dialog.open && dialog.matches(":modal")) top = dialog;
  return top;
}

/** Moves focus from the last control to the first (or back with Shift) instead of out of the dialog. */
function wrapTab(state: ModalState, event: KeyboardEvent): void {
  if (event.key !== "Tab" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const dialog = topModal(state);
  if (dialog === null) return;
  const items = [...dialog.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (element) => element.tabIndex >= 0 && !element.matches(":disabled") && element.checkVisibility(),
  );
  const first = items[0];
  const last = items[items.length - 1];
  if (first === undefined || last === undefined) return;
  const active = document.activeElement;
  const outside = active === null || !dialog.contains(active);
  if (event.shiftKey ? outside || active === first : outside || active === last) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

/**
 * Watches `root` for modal dialogs being inserted, removed or closed (Escape, `form method="dialog"`). The core
 * calls it once, when it loaded this chunk.
 *
 * @example
 * ```ts
 * watchModals(document, { openers, openInserted });
 * ```
 */
export function watchModals(root: Document, state: ModalState): void {
  new MutationObserver(() => {
    scan(root, state);
  }).observe(root.documentElement, { childList: true, subtree: true });
  // `close` does not bubble; a listener on the way down sees every dialog's.
  root.addEventListener(
    "close",
    (event) => {
      if (event.target instanceof HTMLDialogElement && state.openers.has(event.target)) {
        returnFocus(state, event.target);
      }
    },
    true,
  );
  root.addEventListener(
    "keydown",
    (event) => {
      wrapTab(state, event);
    },
    true,
  );
  scan(root, state);
}
