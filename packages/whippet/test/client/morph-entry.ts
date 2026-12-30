/**
 * Browser entry for `morph.e2e.ts`: bundled on the fly and loaded into a blank Chromium page, where it puts the
 * morph on `window` for the tests to call. Never part of the runtime.
 */
import { morph, type MorphHooks } from "../../src/client/morph";

/** What the tests call in the page. */
export interface MorphTestApi {
  readonly morph: typeof morph;
  /** Morphs `root` into the same element holding `html`, as a live update does. */
  morphTo(root: Element, html: string, hooks?: MorphHooks): void;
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
};
