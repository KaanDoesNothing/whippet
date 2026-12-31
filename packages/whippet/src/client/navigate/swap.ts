/**
 * Puts the next page in place of the current one (decisions 0311 and 0313): the head is merged, the body is
 * replaced, and elements marked `data-persist="name"` move into the new body when it has an element of the same
 * name, keeping their state (a playing video, an open sidebar, a live component).
 *
 * The body is replaced rather than morphed (decision 0311): every component of the new page then starts exactly as
 * on a full load, and nothing of the old page lingers in a reused element.
 */
import { chunks } from "./chunks";
import { describeItem, planHead, type HeadItem } from "./head";

/** How long a new stylesheet may take before the swap goes ahead without it. */
const STYLESHEET_TIMEOUT_MS = 4000;

/** Elements navigation adds itself, which belong to no page. */
const OWN = "[data-whippet-progress],[data-whippet-announcer]";

function describe(element: Element): HeadItem {
  return describeItem({
    tag: element.localName,
    rel: element.getAttribute("rel"),
    href: element instanceof HTMLLinkElement ? element.href : null,
    src: element instanceof HTMLScriptElement && element.hasAttribute("src") ? element.src : null,
    html: element.outerHTML,
    text: element.textContent,
  });
}

/**
 * A copy of `script` that runs when inserted. Scripts parsed by `DOMParser` or cloned are marked as already
 * handled and never run, so every attribute and the text are copied onto a new element.
 *
 * @example
 * ```ts
 * document.body.append(runnable(parsed.querySelector("script")));
 * ```
 */
export function runnable(script: HTMLScriptElement): HTMLScriptElement {
  const copy = document.createElement("script");
  for (const { name, value } of script.attributes) copy.setAttribute(name, value);
  copy.textContent = script.textContent;
  return copy;
}

/** Resolves once `link` loaded or failed, or after a timeout: a broken stylesheet must not block the page. */
function loaded(link: HTMLLinkElement): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, STYLESHEET_TIMEOUT_MS);
    link.addEventListener("load", done, { once: true });
    link.addEventListener("error", done, { once: true });
  });
}

/** `parent.moveBefore` where the browser has it (it keeps iframes loaded and media playing), else `insertBefore`. */
function move(parent: Node, node: Node, before: Node | null): void {
  const moveBefore: unknown = Reflect.get(parent, "moveBefore");
  if (typeof moveBefore === "function") {
    try {
      Reflect.apply(moveBefore, parent, [node, before]);
      return;
    } catch {
      // moveBefore refuses some moves (across documents, disconnected nodes); inserting always works.
    }
  }
  parent.insertBefore(node, before);
}

/**
 * The head merge for `next`, split into what runs before and after the body swap.
 *
 * @example
 * ```ts
 * const head = prepareHead(next);
 * await head.before();
 * swapBody(next);
 * head.after();
 * ```
 */
export function prepareHead(next: Document): { before: () => Promise<void>; after: () => void } {
  const currentElements = [...document.head.children];
  const nextElements = [...next.head.children];
  const plan = planHead(currentElements.map(describe), nextElements.map(describe));
  const pick = (indexes: readonly number[], from: readonly Element[]) =>
    indexes.flatMap((index) => {
      const element = from[index];
      return element === undefined ? [] : [element];
    });
  let reapply: (() => void) | undefined;
  return {
    async before() {
      const waits: Promise<void>[] = [];
      // The color mode code is a chunk (decision 0647), loaded before the swap so `after` can apply it at once.
      // Without it (offline) the page keeps the server's class, as without JavaScript.
      if (next.querySelector("script[data-w-color-mode]") !== null) {
        waits.push(
          chunks.colorMode().then(
            (module) => {
              reapply = module.reapplyColorMode;
            },
            () => undefined,
          ),
        );
      }
      for (const element of pick(plan.addBeforeSwap, nextElements)) {
        const copy = document.importNode(element, true);
        if (copy instanceof HTMLLinkElement) waits.push(loaded(copy));
        document.head.append(copy);
      }
      await Promise.all(waits);
    },
    after() {
      for (const element of pick(plan.removeAfterSwap, currentElements)) element.remove();
      for (const element of pick(plan.addAfterSwap, nextElements)) {
        document.head.append(
          element instanceof HTMLScriptElement ? runnable(element) : document.importNode(element, true),
        );
      }
      document.title = next.title;
      // `lang` and `dir` change with the page's locale (decision 0291); classes may carry a theme.
      const html = document.documentElement;
      for (const name of ["lang", "dir", "class"]) {
        const value = next.documentElement.getAttribute(name);
        if (value === null) html.removeAttribute(name);
        else html.setAttribute(name, value);
      }
      // The server rendered the class without the color mode, which only the browser knows (decision 0464).
      reapply?.();
    },
  };
}

/**
 * Replaces the body with `next`'s, moving persisted elements across. Scripts in the new body run, as they would
 * on a full load.
 *
 * @example
 * ```ts
 * swapBody(next);
 * ```
 */
export function swapBody(next: Document): void {
  const old = document.body;
  const body = document.importNode(next.body, true);
  for (const script of body.querySelectorAll("script")) script.replaceWith(runnable(script));
  const kept = new Map<string, Element>();
  for (const element of old.querySelectorAll("[data-persist]")) {
    const name = element.getAttribute("data-persist") ?? "";
    // The outermost element of a name wins; one inside it moves with it.
    if (name !== "" && !kept.has(name)) kept.set(name, element);
  }
  // Both bodies are in the document while persisted elements move, so `moveBefore` keeps their state.
  document.documentElement.insertBefore(body, old.nextSibling);
  for (const placeholder of body.querySelectorAll("[data-persist]")) {
    const name = placeholder.getAttribute("data-persist") ?? "";
    const element = kept.get(name);
    if (element === undefined || !placeholder.isConnected || placeholder.parentNode === null) continue;
    kept.delete(name);
    move(placeholder.parentNode, element, placeholder);
    placeholder.remove();
  }
  for (const own of old.querySelectorAll(OWN)) move(body, own, null);
  old.remove();
}

/**
 * A copy of the current page to show again on back or forward: the whole document, without the elements
 * navigation adds itself. Values typed into fields are written into the copy so they come back too.
 *
 * @example
 * ```ts
 * cache.set(entryId, snapshotPage());
 * ```
 */
export function snapshotPage(): Document {
  const copy = document.implementation.createHTMLDocument("");
  copy.replaceChild(copy.importNode(document.documentElement, true), copy.documentElement);
  for (const own of copy.querySelectorAll(OWN)) own.remove();
  const fields = document.querySelectorAll("input, textarea, select");
  const copies = copy.querySelectorAll("input, textarea, select");
  fields.forEach((field, index) => {
    const target = copies[index];
    if (field instanceof HTMLInputElement && target instanceof HTMLInputElement) {
      if (field.type === "password" || field.type === "file") return;
      if (field.type === "checkbox" || field.type === "radio") target.toggleAttribute("checked", field.checked);
      else target.setAttribute("value", field.value);
    } else if (field instanceof HTMLTextAreaElement && target instanceof HTMLTextAreaElement) {
      target.textContent = field.value;
    } else if (field instanceof HTMLSelectElement && target instanceof HTMLSelectElement) {
      [...target.options].forEach((option, i) =>
        option.toggleAttribute("selected", field.options[i]?.selected === true),
      );
    }
  });
  return copy;
}
