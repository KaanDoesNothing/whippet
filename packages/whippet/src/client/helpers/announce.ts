/**
 * One visually hidden `role="status"` region for the app helpers' announcements (decision 0530): "More loaded",
 * "Your draft was restored". Styled through the CSSOM, so a strict `style-src` allows it.
 */

let region: HTMLElement | null = null;

/** The region, created on first use and again after a page swap removed it. */
function mount(): HTMLElement {
  if (region?.isConnected === true) return region;
  const element = document.createElement("div");
  element.setAttribute("role", "status");
  element.setAttribute("data-whippet-announce", "");
  // The usual visually hidden pattern: read by screen readers, takes no space.
  Object.assign(element.style, {
    position: "absolute",
    width: "1px",
    height: "1px",
    margin: "-1px",
    padding: "0",
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
    border: "0",
  });
  document.body.append(element);
  region = element;
  return element;
}

/**
 * Says `message` to screen readers, politely. The region is created a moment before its first message, because
 * some screen readers ignore a live region that appears with its text already in it.
 *
 * @example
 * ```ts
 * announce("More loaded: 10");
 * ```
 */
export function announce(message: string): void {
  const element = mount();
  element.textContent = "";
  setTimeout(() => {
    element.textContent = message;
  }, 50);
}
