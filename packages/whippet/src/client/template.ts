/**
 * The helpers that render functions of client-rendered blocks call as `$w` (decision 0501): the server's own
 * escaping and attribute rules, which are plain functions without server APIs. A client module imports them from
 * `whippet:template`, so they travel in the page's bundle and only pages with such a block download them, with
 * {@link renderBlocks}, which morphs the blocks into place (decision 0505).
 *
 * @example
 * ```ts
 * import * as $w from "whippet:template";
 * const html = "<p>" + $w.escape(name) + "</p>";
 * ```
 */
import type { BlockHost } from "./client";
import type { MorphHooks } from "./morph";

export { escape, toText as str } from "../server/escape";
// Dynamic tags and the joining of runtime attributes are pieces of their own, `whippet:template-tag` and
// `whippet:template-spread`, imported only by modules whose blocks need them (decision 0682).
export { attr, spreadAttrs as attrs, classAttr, lit, spread, styleAttr, text } from "../server/attributes";
export { json } from "../server/json";
export { selected } from "../server/select";

/** The HTML each block rendered last, by holder and render function, so unchanged HTML is not morphed again. */
const rendered = new WeakMap<Element, Map<string, string>>();

/**
 * Renders every client block of a root (decision 0501) with its function and morphs the holder's children into the
 * result, keyed by `data-w-key`, keeping an open dialog and a running transition's classes, and playing the
 * transitions of what left and arrived. Returns whether the root has a block. The runtime calls it, as `blocks`
 * of the compiled module, in the root's effect, so the render functions' reads are tracked.
 *
 * @example
 * ```ts
 * export default { blocks: renderBlocks, fns: [...] };
 * ```
 */
export function renderBlocks(host: BlockHost): boolean {
  const { root, animator } = host;
  const hooks = {
    updating: (element: Element, next: Element) => {
      if (element instanceof HTMLDialogElement && element.open) next.setAttribute("open", "");
      const classes = animator()?.classes(element) ?? [];
      if (classes.length > 0) next.classList.add(...classes);
    },
  };
  const update = (el: Element, index: string, apply: (next: Element, morphHooks: MorphHooks) => void) => {
    const html = host.run(Number(index), el);
    const last = rendered.get(el) ?? new Map<string, string>();
    rendered.set(el, last);
    if (typeof html !== "string" || last.get(index) === html) return;
    last.set(index, html);
    // A copy of the holder parses the HTML in its own context: rows in a `tbody`, options in a `select`.
    const next = el.cloneNode(false);
    if (!(next instanceof Element)) return;
    next.innerHTML = html;
    const animated = animator()?.morphing(el);
    apply(next, animated === undefined ? hooks : { ...hooks, removing: animated.removing });
    animated?.after();
  };
  const blocks = [...root.querySelectorAll("[data-w-block]")];
  if (root.hasAttribute("data-w-block")) blocks.unshift(root);
  for (const el of blocks) {
    const index = el.getAttribute("data-w-block") ?? "";
    if (!el.isConnected || !host.owns(el) || !/^\d+$/.test(index)) continue;
    update(el, index, (next, morphHooks) => {
      host.morph(el, next, morphHooks);
    });
  }
  // Blocks that share a list, a table or a `select` with other children, between two comments (decision 0593).
  const holders = [...root.querySelectorAll("[data-w-ranges]")];
  if (root.hasAttribute("data-w-ranges")) holders.unshift(root);
  for (const el of holders) {
    if (!el.isConnected || !host.owns(el)) continue;
    for (const index of (el.getAttribute("data-w-ranges") ?? "").split(" ")) {
      const range = rangeOf(el, index);
      if (range === null) continue;
      update(el, index, (next, morphHooks) => {
        host.morphRange(el, range.start, range.end, next, morphHooks);
      });
    }
  }
  return blocks.length > 0 || holders.length > 0;
}

/** The comments `w:N` and `/w:N` among the children of `el`, or `null` when either is missing. */
function rangeOf(el: Element, index: string): { start: Comment; end: Comment } | null {
  if (!/^\d+$/.test(index)) return null;
  let start: Comment | null = null;
  for (let node = el.firstChild; node !== null; node = node.nextSibling) {
    if (!(node instanceof Comment)) continue;
    if (start === null && node.data === `w:${index}`) start = node;
    else if (start !== null && node.data === `/w:${index}`) return { start, end: node };
  }
  return null;
}
