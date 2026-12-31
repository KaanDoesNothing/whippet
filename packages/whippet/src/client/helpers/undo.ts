/**
 * The Undo toast of `.undo` (decision 0532). It goes into the page's toast region (decision 0513), so it is
 * announced politely and its timer pauses while the pointer or the focus is on the region. The action is sent
 * when the time is up, when the toast is dismissed (its close button or Escape) or when the page is hidden;
 * **Undo** cancels it.
 *
 * Focus: when a keyboard user started the action and its element disappeared (the row the action removes is hidden at once with
 * `pending(remove, row.id)`), focus would fall to the page, so it moves to the Undo button. After Undo, focus
 * goes back to that element, which is visible again.
 */
import { mountToasts } from "../toast/toaster";
import { h, motion } from "../ui/dom";
import { helperLabels } from "../ui/labels";
import { appLabels } from "./labels";

/**
 * What an action with `.undo` asks for.
 *
 * @example
 * ```ts
 * const request: UndoRequest = { message: "Task removed.", ms: 5000, element: button };
 * ```
 */
export interface UndoRequest {
  /** The toast's text: the element's `data-undo` attribute, or a default. */
  readonly message: string;
  readonly ms: number;
  /** The element whose handler called the action, so focus can go back to it after Undo. */
  readonly element: Element | null;
}

/** Whether focus is lost: on the page itself, or on an element that is no longer shown. */
function focusLost(): boolean {
  const active = document.activeElement;
  if (active === null || active === document.body) return true;
  return active instanceof HTMLElement && active.offsetParent === null && getComputedStyle(active).position !== "fixed";
}

/**
 * Shows the Undo toast for one action and resolves `true` to send it, `false` when the visitor chose Undo.
 *
 * @example
 * ```ts
 * if (await offerUndo({ message: "Task removed.", ms: 5000, element: button })) send();
 * ```
 */
export function offerUndo(request: UndoRequest): Promise<boolean> {
  const region = mountToasts();
  const labels = appLabels();
  const undoLabel = request.element?.getAttribute("data-undo-label") ?? labels.undo;
  const undoButton = h("button", { type: "button", "data-w-undo": "" }, [undoLabel]);
  // Dismissing the toast keeps the change: the action is sent at once.
  const close = h("button", { type: "button", "aria-label": helperLabels().dismiss }, ["×"]);
  // Only a keyboard user gets focus moved; a pointer user is not interrupted, and the timer keeps running.
  const keyboard = request.element?.matches(":focus-visible") === true;
  // Styled like the region's other toasts; the Undo button gets an outline so it reads as a button.
  undoButton.style.setProperty("text-decoration", "underline");
  undoButton.style.setProperty("font-weight", "600");
  undoButton.style.setProperty("font-size", "1rem");
  const item = h("div", { "data-w-toast": "info" }, [h("p", {}, [request.message]), undoButton, close]);

  return new Promise<boolean>((resolve) => {
    let left = request.ms;
    let started = Date.now();
    let handle: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    const timer = {
      pause: () => {
        clearTimeout(handle);
        left -= Date.now() - started;
      },
      resume: () => {
        started = Date.now();
        clearTimeout(handle);
        handle = setTimeout(
          () => {
            finish(true);
          },
          Math.max(0, left),
        );
      },
    };
    const onHidden = () => {
      // Leaving or hiding the page must not lose the action: it is sent now, while the page can still send it.
      if (document.visibilityState === "hidden") finish(true);
    };
    function finish(send: boolean): void {
      if (finished) return;
      finished = true;
      clearTimeout(handle);
      region.timers.delete(timer);
      document.removeEventListener("visibilitychange", onHidden);
      const hadFocus = item.contains(document.activeElement);
      resolve(send);
      void motion(item, "out").then(() => {
        item.remove();
        if (region.element.childElementCount === 0) region.paused = false;
        if (!hadFocus) return;
        // Undone, the element is shown again by the next render of its `pending()`; wait one frame for it.
        requestAnimationFrame(() => {
          const back = request.element;
          if (back instanceof HTMLElement && back.isConnected && back.offsetParent !== null) back.focus();
          else region.element.querySelector("button")?.focus();
        });
      });
    }
    undoButton.addEventListener("click", () => {
      finish(false);
    });
    close.addEventListener("click", () => {
      finish(true);
    });
    item.addEventListener("keydown", (event) => {
      if (event.key === "Escape") finish(true);
    });
    document.addEventListener("visibilitychange", onHidden);
    region.element.append(item);
    region.timers.add(timer);
    void motion(item, "in");
    if (region.paused) started = Date.now();
    else timer.resume();
    // The element that started it is hidden by now when the action removes it; focus would be lost.
    requestAnimationFrame(() => {
      if (!finished && keyboard && focusLost()) undoButton.focus();
    });
  });
}
