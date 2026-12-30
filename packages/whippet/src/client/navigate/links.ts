/**
 * Reads the facts of {@link ./eligible} from real links, forms and events.
 */
import type { ClickFacts, FormFacts, LinkFacts } from "./eligible";

/** Whether `element` or an ancestor opted out of navigation with `data-reload` (any value but `"false"`). */
function optedOut(element: Element): boolean {
  const marked = element.closest("[data-reload]");
  return marked !== null && marked.getAttribute("data-reload") !== "false";
}

/**
 * The link an event happened in: `<a href>` or `<area href>`, including inside an SVG `<a>`.
 *
 * @example
 * ```ts
 * const link = linkOf(event.target);
 * ```
 */
export function linkOf(target: EventTarget | null): HTMLAnchorElement | HTMLAreaElement | null {
  if (!(target instanceof Element)) return null;
  const link = target.closest("a[href], area[href]");
  return link instanceof HTMLAnchorElement || link instanceof HTMLAreaElement ? link : null;
}

/**
 * The facts of a link.
 *
 * @example
 * ```ts
 * const facts = linkFacts(link);
 * ```
 */
export function linkFacts(link: HTMLAnchorElement | HTMLAreaElement): LinkFacts {
  return {
    href: link.getAttribute("href"),
    target: link.getAttribute("target"),
    download: link.hasAttribute("download"),
    reload: optedOut(link),
  };
}

/**
 * The facts of a click.
 *
 * @example
 * ```ts
 * const facts = clickFacts(event);
 * ```
 */
export function clickFacts(event: MouseEvent): ClickFacts {
  return {
    button: event.button,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    defaultPrevented: event.defaultPrevented,
  };
}

/**
 * The facts of a form submission, with the submit button's overrides applied.
 *
 * @example
 * ```ts
 * const facts = formFacts(form, event.submitter);
 * ```
 */
export function formFacts(form: HTMLFormElement, submitter: HTMLElement | null): FormFacts {
  const button = submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement ? submitter : null;
  const method = (button?.getAttribute("formmethod") ?? form.getAttribute("method") ?? "get").toLowerCase();
  return {
    method,
    action: button?.getAttribute("formaction") ?? form.getAttribute("action"),
    target: button?.getAttribute("formtarget") ?? form.getAttribute("target"),
    reload: optedOut(form) || (button !== null && optedOut(button)),
  };
}

/**
 * The prefetch a link asks for: `data-prefetch="viewport"`, `"hover"` or `"false"`, else `null` (the site's default).
 *
 * @example
 * ```ts
 * linkPrefetch(link); // "viewport"
 * ```
 */
export function linkPrefetch(link: Element): "hover" | "viewport" | false | null {
  const value = link.getAttribute("data-prefetch");
  if (value === "viewport" || value === "hover") return value;
  if (value === "false") return false;
  return null;
}
