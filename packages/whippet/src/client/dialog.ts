/**
 * `dialog(modal)` (brief, "Client state"; decision 0273): a `<dialog data-w-modal>` opens with `showModal()` when
 * it is inserted, so the browser traps focus and closes it on Escape, and focus goes back to the element that
 * had it when the dialog opened, once the dialog is closed or removed.
 */

/** Open modals and the element to give focus back to. */
const openers = new Map<HTMLDialogElement, Element | null>();
/** Dialogs already opened once: inserting opens, but a dialog the visitor closed stays closed. */
const seen = new WeakSet<HTMLDialogElement>();

function isModal(element: Element): element is HTMLDialogElement {
  return element instanceof HTMLDialogElement && element.hasAttribute("data-w-modal");
}

/**
 * Opens `dialog` as a modal, remembering the focused element to return to.
 *
 * @example
 * ```ts
 * openModal(document.querySelector("dialog")!);
 * ```
 */
export function openModal(dialog: HTMLDialogElement): void {
  seen.add(dialog);
  if (dialog.open || !dialog.isConnected) return;
  openers.set(dialog, document.activeElement);
  dialog.showModal();
}

function returnFocus(dialog: HTMLDialogElement): void {
  const opener = openers.get(dialog);
  openers.delete(dialog);
  const active = document.activeElement;
  // Only when focus is lost (on the body) or still in the dialog: never take it from where the visitor moved it.
  const lost = active === null || active === document.body || dialog.contains(active);
  if (lost && opener instanceof HTMLElement && opener.isConnected) opener.focus();
}

/**
 * Shows or hides an element for `show` (`data-w-show`): a modal dialog opens and closes, anything else toggles
 * `hidden`, which the runtime's stylesheet makes win over the page's own `display`.
 *
 * @example
 * ```ts
 * setShown(element, Boolean(value));
 * ```
 */
export function setShown(element: Element, shown: boolean): void {
  if (element.hasAttribute("hidden") === shown) element.toggleAttribute("hidden", !shown);
  if (!isModal(element)) return;
  if (shown) openModal(element);
  else if (element.open) element.close();
}

/** Opens inserted modals and gives focus back for removed ones. */
function scan(root: Document): void {
  for (const dialog of [...openers.keys()]) if (!dialog.isConnected) returnFocus(dialog);
  for (const dialog of root.querySelectorAll("dialog[data-w-modal]:not([data-w-show])")) {
    if (isModal(dialog) && !seen.has(dialog)) openModal(dialog);
  }
}

/**
 * Watches `root` for modal dialogs being inserted, removed or closed (Escape, `form method="dialog"`). Called
 * once when the runtime starts.
 *
 * @example
 * ```ts
 * watchDialogs(document);
 * ```
 */
export function watchDialogs(root: Document): void {
  new MutationObserver(() => {
    scan(root);
  }).observe(root.documentElement, { childList: true, subtree: true });
  // `close` does not bubble; a listener on the way down sees every dialog's.
  root.addEventListener(
    "close",
    (event) => {
      if (event.target instanceof HTMLDialogElement && openers.has(event.target)) returnFocus(event.target);
    },
    true,
  );
  scan(root);
}
