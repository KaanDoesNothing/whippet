/**
 * `copy()` and `share()` from `whippet-lang/client` (decision 0515), for handlers: `on:click={copy(link.url)}`.
 * Both give feedback through a toast and fall back when the browser lacks the API: `copy` uses a hidden text field
 * when the Clipboard API is missing or refused, and `share` copies the link when the Web Share API is missing. No
 * inline script or style is involved, so both work under a strict CSP. On the server they do nothing.
 */
import { showToast } from "../toast/toaster";
import { helperLabels } from "../ui/labels";

/**
 * Options of {@link copy}.
 *
 * @example
 * ```ts
 * const options: CopyOptions = { message: "Address copied" };
 * ```
 */
export interface CopyOptions {
  /** The toast after copying; `false` shows none. Default: "Copied" in the page's language. */
  readonly message?: string | false;
}

/** The legacy way, for browsers without the Clipboard API or pages that are not a secure context. */
function copyWithSelection(text: string): boolean {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  // Off screen through the CSSOM, which a strict `style-src` allows.
  field.style.position = "fixed";
  field.style.top = "-1000px";
  const focused = document.activeElement;
  document.body.append(field);
  field.select();
  let done: boolean;
  try {
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- the only way without the Clipboard API.
    done = document.execCommand("copy");
  } catch {
    done = false;
  }
  field.remove();
  if (focused instanceof HTMLElement) focused.focus();
  return done;
}

async function writeText(text: string): Promise<boolean> {
  try {
    // Missing outside secure contexts, although the DOM types always declare it.
    if ("clipboard" in navigator) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused (no permission, not focused): try the legacy way below.
  }
  return copyWithSelection(text);
}

/**
 * Copies `text` to the clipboard and shows a toast ("Copied", or "Could not copy" when it failed). Resolves to
 * whether it worked.
 *
 * @example
 * ```whip
 * @import { copy } from "whippet-lang/client"
 *
 * button(type="button" on:click={copy(invite.url)}) Copy invite link
 * ```
 */
export async function copy(text: string, options: CopyOptions = {}): Promise<boolean> {
  if (typeof document === "undefined") return false;
  const done = await writeText(text);
  const words = helperLabels();
  if (!done) showToast(words.copyFailed, { tone: "error" });
  else if (options.message !== false) showToast(options.message ?? words.copied, { tone: "success" });
  return done;
}

/**
 * What to share: at least one of the three.
 *
 * @example
 * ```ts
 * const data: ShareData = { title: "Whippet", url: "https://example.com" };
 * ```
 */
export interface ShareData {
  readonly title?: string;
  readonly text?: string;
  readonly url?: string;
}

/**
 * Options of {@link share}.
 *
 * @example
 * ```ts
 * const options: ShareOptions = { message: "Link copied, paste it anywhere" };
 * ```
 */
export interface ShareOptions {
  /** The toast after the fallback copied the link; `false` shows none. Default: "Link copied". */
  readonly message?: string | false;
}

/**
 * How {@link share} ended.
 *
 * @example
 * ```ts
 * const result: ShareResult = await share({ url: location.href });
 * if (result === "copied") toast("Link copied");
 * ```
 */
export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

/**
 * Opens the system's share sheet, or, where there is none (most desktop browsers), copies the URL (or the text)
 * and says so in a toast. Resolves to how it ended; closing the share sheet is `"cancelled"`.
 *
 * @example
 * ```whip
 * @import { share } from "whippet-lang/client"
 *
 * button(type="button" on:click={share({ title: post.title, url: post.url })}) Share
 * ```
 */
export async function share(data: ShareData, options: ShareOptions = {}): Promise<ShareResult> {
  if (typeof document === "undefined") return "failed";
  const shareable = { ...data };
  // Missing on most desktop browsers, although the DOM types always declare them.
  if ("share" in navigator && (!("canShare" in navigator) || navigator.canShare(shareable))) {
    try {
      await navigator.share(shareable);
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      // Not allowed here (no user gesture, a frame): fall back to copying.
    }
  }
  const text = data.url ?? data.text ?? data.title ?? "";
  const words = helperLabels();
  const done = await copy(text, { message: options.message ?? words.linkCopied });
  return done ? "copied" : "failed";
}
