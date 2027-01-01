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
 * On a full load the browser scrolls to a `#hash` target in late content itself when the page finishes parsing,
 * even after the visitor scrolled. A target that arrives after the visitor scrolled, typed, touched or clicked
 * keeps its id only from the `load` event on, so the browser leaves them where they are (decision 0800). Safari gives
 * up on a target the parser had not reached by the end of parsing; after `load`, a target that is not `:target` is
 * gone to as the others do, unless the visitor took over or the page is no longer untouched (decision 0845).
 *
 * @example
 * ```ts
 * placeStreamed(document);
 * ```
 */
export function placeStreamed(doc: Document): void {
  let target = "";
  let tookOver = false;
  // Only on a full load: smooth navigation places a late target itself (`navigate/late.ts`). An `async` script may
  // run after parsing, before `load` (Safari often does).
  if (doc.readyState !== "complete" && location.hash.length > 1) {
    target = location.hash.slice(1);
    try {
      target = decodeURIComponent(target);
    } catch {
      // A malformed escape is looked up as written, as the browser does.
    }
    for (const type of ["wheel", "keydown", "touchstart", "pointerdown"]) {
      addEventListener(
        type,
        () => {
          tookOver = true;
        },
        { capture: true, passive: true, once: true },
      );
    }
    addEventListener(
      "load",
      () => {
        // A task after `load`, when Chromium and Firefox have gone to the target: only Safari has not. It may run
        // this script after parsing, too late to see the visitor scroll or type, so a page that is no longer at the
        // top with nothing focused stays where it is. Going to the same URL again is a same-document navigation to
        // the fragment, so `:target` matches, as it should.
        setTimeout(() => {
          const untouched = !tookOver && scrollX === 0 && scrollY === 0 && doc.activeElement === doc.body;
          if (untouched && doc.getElementById(target) !== null && doc.querySelector(":target") === null) {
            location.replace(location.href);
          }
        });
      },
      { once: true },
    );
  }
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
    // The `fetch` results of the content join the page's payload before the content arrives, so its client
    // components hydrate instead of fetching again (decision 0776). `whippet-data` is `PAYLOAD_ID`.
    const data = template.getAttribute("data-w-data");
    if (data !== null) {
      let payload = doc.getElementById("whippet-data");
      if (payload === null) {
        payload = doc.createElement("script");
        payload.setAttribute("type", "application/json");
        payload.id = "whippet-data";
        doc.body.append(payload);
      }
      try {
        const text = payload.textContent;
        const page: unknown = JSON.parse(text === "" ? "{}" : text);
        const late: unknown = JSON.parse(data);
        if (typeof page === "object" && page !== null && typeof late === "object" && late !== null) {
          const known: unknown = Reflect.get(page, "data");
          Reflect.set(page, "data", { ...(typeof known === "object" ? known : {}), ...late });
          // `<` stays escaped, as the server wrote it, so the element's text can never end the script.
          payload.textContent = JSON.stringify(page).replace(/</g, "\\u003c");
        }
      } catch {
        // A payload that does not parse is ignored, as the runtime ignores it: the components fetch for themselves.
      }
    }
    const late = tookOver ? template.content.getElementById(target) : null;
    if (late !== null) {
      late.removeAttribute("id");
      addEventListener(
        "load",
        () => {
          // A task after `load`: Firefox tries the `#hash` once more right after the load event, and would jump.
          setTimeout(() => {
            late.id = target;
          });
        },
        { once: true },
      );
    }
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
