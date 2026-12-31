/**
 * The script that places streamed content (decision 0741). The server sends each `@await` block's content as
 * `<template data-w-chunk="id">…</template><!--w:c-->` at the end of the body; this script replaces the block's
 * `@pending` content, between `<!--w:d:id-->` and `<!--/w:d:id-->`, with the template's content. It is a classic
 * `async` script, so it runs while the page is still arriving, and an external file, so a Content Security Policy
 * without `unsafe-inline` allows it. Nothing here imports anything: the server sends {@link placeStreamed}'s own
 * source.
 */

/**
 * Watches `doc` and moves every complete chunk into place, now and as more of the page arrives. A chunk whose
 * markers are not in the page yet (content inside content that has not arrived) waits for the next one.
 *
 * @example
 * ```ts
 * placeStreamed(document);
 * ```
 */
export function placeStreamed(doc: Document): void {
  const markers = (id: string): [Comment, Comment] | null => {
    const walker = doc.createTreeWalker(doc.documentElement, 128);
    let open: Comment | null = null;
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      // The tree walker only shows comments (`NodeFilter.SHOW_COMMENT`).
      const comment = node as Comment;
      if (comment.data === `w:d:${id}`) open = comment;
      else if (open !== null && comment.data === `/w:d:${id}`) return [open, comment];
    }
    return null;
  };
  const place = (template: HTMLTemplateElement): boolean => {
    const id = template.getAttribute("data-w-chunk") ?? "";
    const found = markers(id);
    if (found === null) return false;
    const [open, close] = found;
    const parent = open.parentNode;
    if (parent === null) return false;
    while (open.nextSibling !== null && open.nextSibling !== close) parent.removeChild(open.nextSibling);
    parent.insertBefore(template.content, close);
    open.remove();
    close.remove();
    // The comment after the template only said that it was complete.
    if (template.nextSibling?.nodeType === 8) template.nextSibling.remove();
    template.remove();
    doc.dispatchEvent(new CustomEvent("whippet:streamed", { detail: { id } }));
    return true;
  };
  const run = (final: boolean): void => {
    let moved = true;
    while (moved) {
      moved = false;
      for (const template of Array.from(doc.querySelectorAll<HTMLTemplateElement>("template[data-w-chunk]"))) {
        // A template the parser is still filling has nothing after it yet.
        if (!final && template.nextSibling === null) continue;
        if (place(template)) moved = true;
      }
    }
  };
  run(doc.readyState !== "loading");
  if (doc.readyState !== "loading") return;
  const observer = new MutationObserver(() => {
    run(false);
  });
  observer.observe(doc.documentElement, { childList: true, subtree: true });
  doc.addEventListener("DOMContentLoaded", () => {
    observer.disconnect();
    run(true);
  });
}
