/**
 * The toasts script (decision 0513), linked by `@whippetHead` when the config says `toasts: true`. It adds the
 * toast region as the page loads, so the live region exists before the first message, and shows a toast for every
 * `toast` event that reaches `window`: `dispatch("toast", { message, tone })` from an action, or a plain
 * `CustomEvent`. Separate from the runtime, so pages of apps without toasts do not download it.
 */
import { mountToasts, showToast, type ToastOptions, type ToastTone } from "./toaster";

const TONES: ReadonlySet<string> = new Set(["info", "success", "warning", "error"]);

/**
 * The message and tone of a `toast` event's detail: a string, or `{ message, tone?, duration? }`.
 *
 * @example
 * ```ts
 * toastDetail({ message: "Saved", tone: "success" }); // { message: "Saved", tone: "success" }
 * ```
 */
export function toastDetail(detail: unknown): (ToastOptions & { message: string }) | null {
  if (typeof detail === "string") return detail === "" ? null : { message: detail };
  if (typeof detail !== "object" || detail === null) return null;
  const message: unknown = Reflect.get(detail, "message");
  if (typeof message !== "string" || message === "") return null;
  const tone: unknown = Reflect.get(detail, "tone");
  const duration: unknown = Reflect.get(detail, "duration");
  const description: unknown = Reflect.get(detail, "description");
  const action: unknown = Reflect.get(detail, "action");
  return {
    message,
    // Checked against the four tone names just before.
    ...(typeof tone === "string" && TONES.has(tone) ? { tone: tone as ToastTone } : {}),
    ...(typeof duration === "number" && duration >= 0 ? { duration } : {}),
    ...(typeof description === "string" ? { description } : {}),
    // An action is a label and the name of the event its button sends (decision 0678).
    ...(isAction(action) ? { action } : {}),
  };
}

function isAction(value: unknown): value is NonNullable<ToastOptions["action"]> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "label") === "string" &&
    typeof Reflect.get(value, "event") === "string"
  );
}

if (typeof document !== "undefined") {
  mountToasts();
  window.addEventListener("toast", (event) => {
    const found = toastDetail(event instanceof CustomEvent ? event.detail : null);
    if (found !== null) showToast(found.message, found);
  });
  // A page swap may replace `body`; the region comes back before the next message.
  document.addEventListener("whippet:navigated", () => {
    mountToasts();
  });
}
