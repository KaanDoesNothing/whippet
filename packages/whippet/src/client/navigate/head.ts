/**
 * How the `<head>` of the next page replaces the current one (decision 0313). Elements are compared by a key, so
 * a stylesheet or script both pages share is left alone: it is not downloaded, parsed or run again.
 *
 * - **Stylesheets and `<style>`** of the next page are added before the body is swapped (and waited for, so
 *   nothing shows unstyled); those the next page lacks are removed after the swap.
 * - **Scripts** are added when new and never removed: a script that ran cannot be undone, and the live runtime
 *   must keep running for components a later page may have.
 * - **Everything else** (`meta`, `link rel=canonical`, `base`, …) is replaced by the next page's.
 * - **`<title>`** is set from the next page.
 *
 * The plan is computed from plain descriptions, so it is unit tested without a browser.
 */

/** What kind of head element an item is, which decides how it is merged. */
export type HeadKind = "title" | "style" | "script" | "other";

/**
 * One element of a head, described by {@link describeItem}.
 *
 * @example
 * ```ts
 * const item: HeadItem = { kind: "style", key: 'link:/_whippet/styles/3f9a.css' };
 * ```
 */
export interface HeadItem {
  readonly kind: HeadKind;
  /** Equal keys mean the same element: the `href` of a stylesheet, the `src` of a script, else the markup. */
  readonly key: string;
}

/**
 * What to do to the current head, by index into the item lists given to {@link planHead}.
 *
 * @example
 * ```ts
 * const plan: HeadPlan = { addBeforeSwap: [0], addAfterSwap: [2], removeAfterSwap: [1] };
 * ```
 */
export interface HeadPlan {
  /** Next-page stylesheets and styles to insert, and wait for, before the body changes. */
  readonly addBeforeSwap: readonly number[];
  /** Next-page scripts and other elements to insert after the swap. */
  readonly addAfterSwap: readonly number[];
  /** Current elements the next page does not have, removed after the swap. Never a script. */
  readonly removeAfterSwap: readonly number[];
}

/**
 * Plans how `current` becomes `next`. Titles are left out: the caller sets `document.title`.
 *
 * @example
 * ```ts
 * planHead(
 *   [{ kind: "style", key: "link:/a.css" }],
 *   [{ kind: "style", key: "link:/b.css" }],
 * ); // { addBeforeSwap: [0], addAfterSwap: [], removeAfterSwap: [0] }
 * ```
 */
export function planHead(current: readonly HeadItem[], next: readonly HeadItem[]): HeadPlan {
  const have = new Set(current.map((item) => item.key));
  const want = new Set(next.map((item) => item.key));
  const addBeforeSwap: number[] = [];
  const addAfterSwap: number[] = [];
  const removeAfterSwap: number[] = [];
  next.forEach((item, index) => {
    if (item.kind === "title" || have.has(item.key)) return;
    have.add(item.key);
    (item.kind === "style" ? addBeforeSwap : addAfterSwap).push(index);
  });
  current.forEach((item, index) => {
    if (item.kind !== "title" && item.kind !== "script" && !want.has(item.key)) removeAfterSwap.push(index);
  });
  return { addBeforeSwap, addAfterSwap, removeAfterSwap };
}

/**
 * The plain facts {@link describeItem} needs about an element.
 *
 * @example
 * ```ts
 * const facts: ElementFacts = { tag: "link", rel: "stylesheet", href: "/a.css", src: null, html: '<link rel="stylesheet" href="/a.css">', text: "" };
 * ```
 */
export interface ElementFacts {
  /** Lower-case tag name. */
  readonly tag: string;
  readonly rel: string | null;
  /** The resolved `href` (`link.href`), so `/a.css` and `a.css` on the same page agree. */
  readonly href: string | null;
  /** The resolved `src` of a script. */
  readonly src: string | null;
  /** The element's outer HTML. */
  readonly html: string;
  /** Its text, for inline styles and scripts. */
  readonly text: string;
}

/**
 * Describes one head element by its facts.
 *
 * @example
 * ```ts
 * describeItem({ tag: "script", rel: null, href: null, src: "https://a.test/x.js", html: "", text: "" });
 * // { kind: "script", key: "script:https://a.test/x.js" }
 * ```
 */
export function describeItem(facts: ElementFacts): HeadItem {
  switch (facts.tag) {
    case "title":
      return { kind: "title", key: "title" };
    case "style":
      return { kind: "style", key: `style:${facts.text}` };
    case "script":
      return {
        kind: "script",
        key: facts.src === null || facts.src === "" ? `inline:${facts.text}` : `script:${facts.src}`,
      };
    case "link":
      if (facts.rel?.toLowerCase().split(/\s+/).includes("stylesheet") === true && facts.href !== null) {
        return { kind: "style", key: `link:${facts.href}` };
      }
      return { kind: "other", key: facts.html };
    default:
      return { kind: "other", key: facts.html };
  }
}
