/**
 * What a screen reader user notices after a page swap (decision 0316). A full load moves the reading position to
 * the top and reads the new title; a swap does neither on its own, so navigation moves focus to the page's main
 * heading and announces the title through a polite live region.
 */

let region: HTMLElement | null = null;

/** The live region, created once and moved into each new body so assistive technology keeps tracking it. */
function liveRegion(): HTMLElement {
  if (region === null) {
    region = document.createElement("div");
    region.setAttribute("data-whippet-announcer", "");
    region.setAttribute("aria-live", "polite");
    region.setAttribute("aria-atomic", "true");
    // Visually hidden, still read: the usual clip pattern, set through the CSSOM for strict CSP.
    Object.assign(region.style, {
      position: "absolute",
      width: "1px",
      height: "1px",
      margin: "-1px",
      padding: "0",
      overflow: "hidden",
      clip: "rect(0 0 0 0)",
      clipPath: "inset(50%)",
      whiteSpace: "nowrap",
      border: "0",
    });
  }
  if (region.parentElement !== document.body) document.body.append(region);
  return region;
}

/**
 * Announces `text` politely. The region is emptied first and filled on the next frame, so the same title twice
 * (a page reloaded in place) is still read.
 *
 * @example
 * ```ts
 * announce(document.title);
 * ```
 */
export function announce(text: string): void {
  const target = liveRegion();
  target.textContent = "";
  requestAnimationFrame(() => {
    target.textContent = text;
  });
}

/**
 * The element focus moves to after a swap: the element the URL's hash names, else the first heading in `main`,
 * else `main`, else the first `h1`, else the body.
 *
 * @example
 * ```ts
 * focusTarget(document, ""); // <h1> inside <main>
 * ```
 */
export function focusTarget(root: Document, hash: string): HTMLElement {
  if (hash.length > 1) {
    let id = hash.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      // A malformed escape is looked up as written.
    }
    const named = root.getElementById(id);
    if (named instanceof HTMLElement) return named;
  }
  const candidates = [root.querySelector("main h1, main h2"), root.querySelector("main"), root.querySelector("h1")];
  for (const candidate of candidates) if (candidate instanceof HTMLElement) return candidate;
  return root.body;
}

/**
 * Moves focus to `element` without scrolling (the caller already placed the scroll). An element that cannot take
 * focus gets `tabindex="-1"`, which keeps it out of the Tab order.
 *
 * @example
 * ```ts
 * moveFocus(focusTarget(document, location.hash));
 * ```
 */
export function moveFocus(element: HTMLElement): void {
  if (element !== document.body && element.tabIndex < 0 && !element.hasAttribute("tabindex")) {
    element.setAttribute("tabindex", "-1");
  }
  element.focus({ preventScroll: true });
}
