/**
 * The message the runtime shows when an action could not reach the server or the server refused it (brief, "How a
 * live update works"). It is announced (`role="alert"`), can be dismissed with its button or Escape, and never
 * touches the page's own fields, so nothing typed is lost.
 *
 * Styles are set through the CSSOM rather than a `style` attribute, so a policy without `'unsafe-inline'` for
 * styles still allows them. Authors can restyle it through `[data-whippet-notice]`.
 */

/** What the notice says and offers. */
export interface NoticeOptions {
  readonly message: string;
  /** Shows a "Try again" button that calls this. */
  readonly retry?: () => void;
}

let current: HTMLElement | null = null;
/** Where focus was when the notice appeared, so dismissing it from the keyboard does not strand focus. */
let returnFocus: HTMLElement | null = null;

function button(label: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = label;
  Object.assign(element.style, {
    font: "inherit",
    padding: "0.25rem 0.75rem",
    border: "1px solid #ffffff",
    borderRadius: "0.25rem",
    background: "transparent",
    color: "#ffffff",
    cursor: "pointer",
  });
  element.addEventListener("click", onClick);
  return element;
}

/**
 * Removes the notice, if one is shown, and moves focus back to where it was when the notice appeared if focus was
 * inside it.
 *
 * @example
 * ```ts
 * hideNotice();
 * ```
 */
export function hideNotice(): void {
  const notice = current;
  if (notice === null) return;
  current = null;
  const hadFocus = notice.contains(document.activeElement);
  notice.remove();
  if (hadFocus && returnFocus?.isConnected === true) returnFocus.focus();
  returnFocus = null;
}

/**
 * Shows `options.message` at the bottom of the viewport, replacing any notice already shown. Focus stays where it
 * is: the message is announced by screen readers, and the keyboard reaches its buttons with Tab.
 *
 * @example
 * ```ts
 * showNotice({ message: "Could not reach the server.", retry: () => send() });
 * ```
 */
export function showNotice(options: NoticeOptions): void {
  const active = document.activeElement;
  const focused = active instanceof HTMLElement && active !== document.body ? active : null;
  if (!current?.contains(focused)) returnFocus = focused;
  current?.remove();

  const notice = document.createElement("div");
  notice.setAttribute("role", "alert");
  notice.setAttribute("data-whippet-notice", "");
  Object.assign(notice.style, {
    position: "fixed",
    insetInline: "1rem",
    bottom: "1rem",
    zIndex: "2147483647",
    maxWidth: "40rem",
    marginInline: "auto",
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "0.75rem",
    padding: "0.75rem 1rem",
    borderRadius: "0.5rem",
    background: "#1f2328",
    color: "#ffffff",
    font: "1rem/1.4 system-ui, sans-serif",
    boxShadow: "0 4px 16px rgb(0 0 0 / 0.3)",
  });
  const text = document.createElement("p");
  text.textContent = options.message;
  Object.assign(text.style, { margin: "0", flex: "1 1 16rem" });
  notice.append(text);
  const retry = options.retry;
  if (retry !== undefined) {
    notice.append(
      button("Try again", () => {
        hideNotice();
        retry();
      }),
    );
  }
  notice.append(button("Dismiss", hideNotice));
  notice.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideNotice();
  });
  document.body.append(notice);
  current = notice;
}
