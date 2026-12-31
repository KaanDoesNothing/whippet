/**
 * Small DOM pieces the built-in helpers share (decisions 0513 to 0516): their styles, their animations and
 * one-per-page state. The helpers can arrive in more than one script (the toasts script and a page's client bundle),
 * so page-wide state lives on `globalThis` under `Symbol.for` keys, which every copy finds.
 */

/**
 * The page's one value under `key`, created by `make` on first use, whichever script asks first.
 *
 * @example
 * ```ts
 * const registry = shared("whippet.shortcuts", () => ({ entries: new Set() }));
 * ```
 */
export function shared<T>(key: string, make: () => T): T {
  const symbol = Symbol.for(key);
  if (!Reflect.has(globalThis, symbol)) Reflect.set(globalThis, symbol, make());
  // Only this function stores under these keys, always with the value `make` built for the same key.
  return Reflect.get(globalThis, symbol) as T;
}

/**
 * Adds a stylesheet to the document once. A constructed stylesheet is set through the CSSOM, so a strict
 * `style-src` without `'unsafe-inline'` allows it (decision 0202).
 *
 * @example
 * ```ts
 * adoptStyles("whippet.toast.css", "[data-w-toasts]{position:fixed}");
 * ```
 */
export function adoptStyles(key: string, css: string): void {
  shared(key, () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return sheet;
  });
}

/**
 * Creates an element with attributes and children (text or elements).
 *
 * @example
 * ```ts
 * const button = h("button", { type: "button" }, ["Close"]);
 * ```
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Readonly<Record<string, string>> = {},
  children: readonly (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Plays a short entrance (`in`) or exit (`out`): a fade with a small rise, as the built-in `fly` transition does,
 * and nothing under `prefers-reduced-motion`. Resolves when it ends.
 *
 * @example
 * ```ts
 * await motion(toast, "out");
 * toast.remove();
 * ```
 */
export function motion(element: Element, direction: "in" | "out"): Promise<void> {
  if (reducedMotion() || typeof element.animate !== "function") return Promise.resolve();
  const frames = [
    { opacity: 0, transform: "translateY(8px)" },
    { opacity: 1, transform: "none" },
  ];
  const animation = element.animate(direction === "in" ? frames : frames.reverse(), {
    duration: direction === "in" ? 200 : 150,
    easing: "ease-out",
  });
  return animation.finished.then(
    () => undefined,
    () => undefined,
  );
}

/**
 * Whether the visitor is typing: the focus is in a text field, a select or editable content.
 *
 * @example
 * ```ts
 * if (isTyping(event.target)) return;
 * ```
 */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return true;
  }
  return (
    target instanceof HTMLInputElement &&
    !/^(?:checkbox|radio|button|submit|reset|range|color|file|image)$/.test(target.type)
  );
}
