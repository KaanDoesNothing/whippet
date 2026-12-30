/**
 * `dialog(modal)` (brief, "Client state"; decision 0273): a `<dialog data-w-modal>` opens with `showModal()` when
 * it is inserted, so the browser makes the page behind it inert and closes it on Escape, and focus goes back to
 * the element that had it when the dialog opened, once the dialog is closed or removed. Tab and Shift+Tab wrap
 * around inside the dialog instead of leaving it for the browser's own controls (decision 0323). With a transition,
 * `show` and Escape play the leave animation before the dialog closes (decision 0354).
 */
import { animator } from "./animate/hooks";

/** Open modals and the element to give focus back to. */
const openers = new Map<HTMLDialogElement, Element | null>();
/** Dialogs already opened once: inserting opens, but a dialog the visitor closed stays closed. */
const seen = new WeakSet<HTMLDialogElement>();

/** Escape on a dialog with a leave animation: the animation plays, then the dialog closes. */
function animateCancel(event: Event): void {
  const dialog = event.currentTarget;
  // Not when a handler kept it open (`on:cancel.prevent`), or when the browser does not let it be kept open.
  if (!(dialog instanceof HTMLDialogElement) || event.defaultPrevented || !event.cancelable) return;
  const close = () => {
    dialog.close();
  };
  if (animator()?.leave(dialog, close) === true) event.preventDefault();
}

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
  if (!seen.has(dialog)) dialog.addEventListener("cancel", animateCancel);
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
  // With a transition the animator toggles the element itself: at once to show, after its animation to hide.
  if (animator()?.show(element, shown, toggle) !== true) toggle(element, shown);
}

function toggle(element: Element, shown: boolean): void {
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

/** What Tab can reach; anything else, or hidden, disabled or `tabindex="-1"`, is skipped. */
const TABBABLE = "a[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex], [contenteditable]";

/** The open modal on top, the one the keyboard is in. */
function topModal(): HTMLDialogElement | null {
  let top: HTMLDialogElement | null = null;
  for (const dialog of openers.keys()) if (dialog.open && dialog.matches(":modal")) top = dialog;
  return top;
}

/** Moves focus from the last control to the first (or back with Shift) instead of out of the dialog. */
function wrapTab(event: KeyboardEvent): void {
  if (event.key !== "Tab" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const dialog = topModal();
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
  root.addEventListener("keydown", wrapTab, true);
  scan(root);
}
