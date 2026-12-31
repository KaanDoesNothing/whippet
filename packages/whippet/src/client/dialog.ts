/**
 * `show` and `dialog(modal)` in the core runtime (brief, "Client state"; decisions 0273 and 0612). `show` toggles
 * `hidden`; a `<dialog data-w-modal>` opens with `showModal()`, at once, so the browser makes the page behind it
 * inert and a transition can animate its `::backdrop`. With a transition, Escape plays the leave animation before
 * the dialog closes (decision 0354).
 *
 * The rest (opening a modal when it is inserted, giving focus back when it closes, keeping Tab inside, decision
 * 0323) is the `dialog` chunk, `./dialog-modal.ts`, which this file loads as soon as the page has a modal: at
 * start, or when one is inserted later. It gets the state below passed in, so the page has one copy of it.
 */
import { animator } from "./animate/hooks";
import { chunks } from "./chunks";

const MODAL = "dialog[data-w-modal]";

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

/** Opens the modals inserted into `root` (not those `show` drives) that never opened before. */
function openInserted(root: Document): void {
  for (const dialog of root.querySelectorAll(`${MODAL}:not([data-w-show])`)) {
    if (dialog instanceof HTMLDialogElement && !seen.has(dialog)) openModal(dialog);
  }
}

/**
 * What the `dialog` chunk shares with the core.
 *
 * @example
 * ```ts
 * watchModals(document, { openers, openInserted });
 * ```
 */
export interface ModalState {
  readonly openers: Map<HTMLDialogElement, Element | null>;
  readonly openInserted: (root: Document) => void;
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
  // A modal dialog is shown and hidden by opening and closing it, never with `hidden` (decision 0671).
  if (!(element instanceof HTMLDialogElement) || !element.matches(MODAL)) {
    if (element.hasAttribute("hidden") === shown) element.toggleAttribute("hidden", !shown);
    return;
  }
  if (shown) {
    // Markup from before decision 0671, or written by hand, may still carry `hidden`, which would keep the open
    // dialog out of the layout and so unable to take focus (decision 0683).
    element.removeAttribute("hidden");
    openModal(element);
  } else if (element.open) element.close();
}

/**
 * Loads the `dialog` chunk once `root` has a modal dialog, now or after a later insert. Called once when the
 * runtime starts.
 *
 * @example
 * ```ts
 * watchDialogs(document);
 * ```
 */
export function watchDialogs(root: Document): void {
  const watch = () => {
    observer.observe(root.documentElement, { childList: true, subtree: true });
  };
  const check = () => {
    if (root.querySelector(MODAL) === null) return;
    // Opened as soon as they are inserted, as the chunk does from then on.
    openInserted(root);
    observer.disconnect();
    chunks.dialog().then(
      (module) => {
        module.watchModals(root, { openers, openInserted });
      },
      (error: unknown) => {
        console.error("[whippet] part of the runtime did not load:", error);
        // Tried again on the next change of the page.
        watch();
      },
    );
  };
  const observer = new MutationObserver(check);
  watch();
  check();
}
