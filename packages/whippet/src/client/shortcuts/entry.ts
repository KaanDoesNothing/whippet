/**
 * The shortcuts script (decision 0516), linked by `@whippetHead` on pages whose HTML lists a shortcut with
 * `data-shortcut`. It gives those elements `aria-keyshortcuts` and opens the help dialog on `?`; the handlers
 * themselves run in the runtime. Separate from the runtime, so pages without shortcuts do not download it.
 */
import { openShortcutHelp } from "./help";
import { describeShortcuts, installShortcuts } from "./registry";

if (typeof document !== "undefined") {
  installShortcuts(openShortcutHelp);
  describeShortcuts(document);
  // After a page swap the new page's elements get their keys too.
  document.addEventListener("whippet:navigated", () => {
    describeShortcuts(document);
  });
}
