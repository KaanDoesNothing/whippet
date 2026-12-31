/**
 * `toast()` from `whippet-lang/client` (decision 0513): a short message in the page's toast region, from browser
 * code (`on:click={toast("Saved")}`) or a plain script. On the server it does nothing, so a template that imports it
 * still renders. The region's code is in this module's import, so only pages whose client code calls `toast` load it.
 */
import { showToast, type ToastOptions } from "./toaster";

export type { ToastOptions, ToastTone } from "./toaster";

/**
 * Shows `message` as a toast: announced by screen readers, paused while hovered or focused, closed with its button
 * or Escape. Returns a function that closes it early.
 *
 * @example
 * ```whip
 * @import { toast } from "whippet-lang/client"
 *
 * button(type="button" on:click={toast("Saved", { tone: "success" })}) Save
 * ```
 */
export function toast(message: string, options: ToastOptions = {}): () => void {
  if (typeof document === "undefined") return () => undefined;
  return showToast(message, options);
}
