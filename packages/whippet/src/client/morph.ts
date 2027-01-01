/**
 * The runtime's DOM patcher (decision 0361), replacing `@alpinejs/morph`: it changes the page into the server's new
 * HTML while reusing every element that still matches, so focus, selection, scroll positions, typed values, open
 * dialogs and running animations survive a live update.
 *
 * Children are matched in one pass. An element with a key (`data-w-key` from `@for ... key`, or an `id`) only ever
 * matches the element with the same key and tag, wherever it is among its siblings, so a reordered list moves
 * elements instead of rewriting them. Other nodes match by position and kind; an unkeyed node that no longer fits
 * is dropped when the next one does, so removing one paragraph does not rebuild the ones after it. Nodes are
 * placed in order behind a cursor: everything before it is final, everything from it on is still to be decided.
 */

/**
 * What a morph tells its caller, and what the caller may change. Every hook is optional.
 *
 * @example
 * ```ts
 * const hooks: MorphHooks = {
 *   updating: (from, to) => {
 *     if (from instanceof HTMLDialogElement && from.open) to.setAttribute("open", "");
 *   },
 * };
 * ```
 */
export interface MorphHooks {
  /** Before `from` takes the attributes of `to`; changing `to` here changes what `from` becomes. */
  readonly updating?: (from: Element, to: Element) => void;
  /** After a new node was inserted. */
  readonly added?: (node: Node) => void;
  /**
   * Before a node is removed. Returning `false` keeps it where it stands (the caller removes it later, for
   * instance after a leave animation); it then matches nothing in this morph.
   */
  readonly removing?: (node: Node) => boolean | undefined;
  /** After a keyed element moved among its siblings. */
  readonly moved?: (element: Element) => void;
}

/** The identity of an element among its siblings: its `data-w-key`, else its `id`. */
function keyOf(node: Node): string | null {
  if (!(node instanceof Element)) return null;
  return node.getAttribute("data-w-key") ?? (node.id === "" ? null : node.id);
}

/** Whether `to` may be patched into `from`: same kind of node, same tag, same key. */
function fits(from: Node, to: Node): boolean {
  if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName) return false;
  return keyOf(from) === keyOf(to);
}

/** Moves `node` before `before`, keeping its state where the browser can (`moveBefore` keeps focus and media). */
function place(parent: Element, node: Node, before: Node | null): void {
  // Not in every browser yet (the DOM types already list it).
  if ("moveBefore" in parent && node.isConnected && parent.isConnected) {
    try {
      parent.moveBefore(node, before);
      return;
    } catch {
      // Some nodes cannot move atomically (across documents, some browsers' edge cases): move them plainly.
    }
  }
  // A plain move drops focus (Safari has no `moveBefore`): a focused field in a moved row gets it back, with its
  // selection (decision 0845).
  const active = document.activeElement;
  const focused = active instanceof HTMLElement && node.contains(active) ? active : null;
  const field = focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement ? focused : null;
  const start = field?.selectionStart ?? null;
  const end = field?.selectionEnd ?? null;
  const direction = field?.selectionDirection ?? undefined;
  parent.insertBefore(node, before);
  if (focused === null || document.activeElement === focused) return;
  focused.focus({ preventScroll: true });
  if (field !== null && start !== null && end !== null) field.setSelectionRange(start, end, direction);
}

function patchAttributes(from: Element, to: Element): void {
  for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
  for (const { name, value } of to.attributes) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
}

/** Patches one matched pair. */
function patch(from: Node, to: Node, hooks: MorphHooks): void {
  if (!(from instanceof Element) || !(to instanceof Element)) {
    // Text and comments.
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    return;
  }
  hooks.updating?.(from, to);
  patchAttributes(from, to);
  // A template's content is a separate fragment; it is replaced, never patched.
  if (from instanceof HTMLTemplateElement && to instanceof HTMLTemplateElement) {
    from.content.replaceChildren(...to.content.childNodes);
    return;
  }
  patchChildren(from, to, hooks);
}

/** Removes `node` unless the `removing` hook keeps it. Returns whether it is gone. */
function remove(node: Node, hooks: MorphHooks): boolean {
  if (hooks.removing?.(node) === false) return false;
  node.parentNode?.removeChild(node);
  return true;
}

/**
 * Patches the children of `from` into those of `to`. With `start` and `end`, only the children between those two
 * (neither included) take part, which is how a range of a list or table is morphed (decision 0593); `null` means
 * the first child and the end of the list.
 */
function patchChildren(
  from: Element,
  to: Element,
  hooks: MorphHooks,
  start: Node | null = null,
  end: Node | null = null,
): void {
  /** The node, or `null` once the range ends. */
  const inRange = (node: Node | null): Node | null => (node === end ? null : node);
  const first = inRange(start === null ? from.firstChild : start.nextSibling);
  /** Keyed children of `from`, by key; a key matched once is taken out. Duplicate keys: the first wins. */
  const keyed = new Map<string, Node>();
  for (let node = first; node !== null; node = inRange(node.nextSibling)) {
    const key = keyOf(node);
    if (key !== null && !keyed.has(key)) keyed.set(key, node);
  }
  /** Keys the new children use, so a keyed old child is kept for its match instead of reused or removed early. */
  const wanted = new Set<string>();
  for (let node = to.firstChild; node !== null; node = node.nextSibling) {
    const key = keyOf(node);
    if (key !== null) wanted.add(key);
  }
  /** Old nodes the caller kept in place while they leave; they match nothing. */
  const kept = new Set<Node>();
  const isWaiting = (node: Node) => {
    const key = keyOf(node);
    return key !== null && wanted.has(key) && keyed.get(key) === node;
  };

  let cursor: Node | null = first;
  /** Moves the cursor past nodes that are not candidates here: kept ones, and keyed ones waiting for their match. */
  const settle = () => {
    while (cursor !== null) {
      const key = keyOf(cursor);
      if (key !== null && !isWaiting(cursor) && !kept.has(cursor)) {
        // A keyed node nothing wants any more goes as soon as the cursor reaches it, so a leave plays in place.
        const next: Node | null = inRange(cursor.nextSibling);
        if (!remove(cursor, hooks)) kept.add(cursor);
        else {
          cursor = next;
          continue;
        }
      }
      if (kept.has(cursor)) {
        cursor = inRange(cursor.nextSibling);
        continue;
      }
      return;
    }
  };

  for (let next = to.firstChild; next !== null;) {
    const incoming: Node = next;
    next = incoming.nextSibling;
    settle();
    const key = keyOf(incoming);
    let match: Node | null = null;
    if (key !== null) {
      const found = keyed.get(key);
      if (found !== undefined && fits(found, incoming) && !kept.has(found)) {
        match = found;
        keyed.delete(key);
      }
    } else if (cursor !== null && !isWaiting(cursor)) {
      if (fits(cursor, incoming)) match = cursor;
      else {
        // The old node at the cursor was removed and the next one is this one: drop it, keep the rest.
        const after = inRange(cursor.nextSibling);
        if (after !== null && !isWaiting(after) && fits(after, incoming) && !(next !== null && fits(cursor, next))) {
          const gone = cursor;
          cursor = after;
          if (!remove(gone, hooks)) kept.add(gone);
          match = cursor;
        }
      }
    }
    if (match === null) {
      // `incoming` belongs to `to`, a scratch element of the same document: it is moved, not copied.
      from.insertBefore(incoming, cursor ?? end);
      hooks.added?.(incoming);
      continue;
    }
    if (match === cursor) cursor = inRange(cursor.nextSibling);
    else {
      place(from, match, cursor ?? end);
      if (match instanceof Element) hooks.moved?.(match);
    }
    patch(match, incoming, hooks);
  }
  // Whatever the cursor did not reach is no longer in the new HTML.
  while (cursor !== null) {
    const node: Node = cursor;
    cursor = inRange(node.nextSibling);
    if (!kept.has(node)) remove(node, hooks);
  }
}

/**
 * Patches `from` (its attributes and children) into a copy of `to`, reusing every node that still matches. `to`
 * is used up: its children are moved into `from` where they are new.
 *
 * @example
 * ```ts
 * const next = root.cloneNode(false) as Element;
 * next.innerHTML = html;
 * morph(root, next, { updating: keepOpenDialogs });
 * ```
 */
export function morph(from: Element, to: Element, hooks: MorphHooks = {}): void {
  hooks.updating?.(from, to);
  patchAttributes(from, to);
  patchChildren(from, to, hooks);
}

/**
 * Patches the children of `parent` between `start` and `end` (two of its children, neither touched) into the
 * children of `to`, as {@link morph} does for all of them. A client-rendered block that shares a list, a table
 * or a `select` with other content sits between two comments instead of in a wrapper (decision 0593).
 *
 * @example
 * ```ts
 * const next = list.cloneNode(false) as Element;
 * next.innerHTML = "<li>a</li><li>b</li>";
 * morphRange(list, startComment, endComment, next);
 * ```
 */
export function morphRange(parent: Element, start: Node, end: Node, to: Element, hooks: MorphHooks = {}): void {
  patchChildren(parent, to, hooks, start, end);
}
