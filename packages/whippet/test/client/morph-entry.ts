/**
 * Browser entry for `morph.e2e.ts`: bundled on the fly and loaded into a blank Chromium page, where it puts the
 * morph on `window` for the tests to call. Never part of the runtime.
 */
import { morph, morphRange, type MorphHooks } from "../../src/client/morph";

/** What the tests call in the page. */
export interface MorphTestApi {
  readonly morph: typeof morph;
  /** Morphs `root` into the same element holding `html`, as a live update does. */
  morphTo(root: Element, html: string, hooks?: MorphHooks): void;
  /**
   * Morphs the children of `parent` between the comments `w:N` and `/w:N` into `html`, parsed in `parent`'s
   * context, as a client block that shares a list or table does (decision 0593).
   */
  rangeTo(parent: Element, index: number, html: string): void;
}

declare global {
  interface Window {
    whippetMorph?: MorphTestApi;
  }
}

window.whippetMorph = {
  morph,
  morphTo(root, html, hooks) {
    const next = root.cloneNode(false);
    if (!(next instanceof Element)) throw new Error("not an element");
    next.innerHTML = html;
    morph(root, next, hooks);
  },
  rangeTo(parent, index, html) {
    const comments = [...parent.childNodes].filter((node): node is Comment => node instanceof Comment);
    const start = comments.find((node) => node.data === `w:${String(index)}`);
    const end = comments.find((node) => node.data === `/w:${String(index)}`);
    const next = parent.cloneNode(false);
    if (start === undefined || end === undefined || !(next instanceof Element)) throw new Error("no range");
    next.innerHTML = html;
    morphRange(parent, start, end, next);
  },
};
