/**
 * Keeps what the visitor is doing across a morph (brief, "How a live update works"): focus, text selection, scroll
 * positions, and values typed since the request was sent.
 *
 * Morphing reuses elements, so most of this survives on its own. This module covers the rest: an element the
 * morph replaced (its equivalent is found again by id, name or position), a focused element the morph moved
 * (moving blurs it), and bound fields, whose new server value must win unless the visitor typed after sending.
 */

let inputs = 0;
const lastInput = new WeakMap<EventTarget, number>();

/**
 * Counts `input` and `change` events in `document`, so {@link editedSince} can tell what was typed after a request
 * was sent. Called once when the runtime starts.
 *
 * @example
 * ```ts
 * trackInput(document);
 * const sentAt = inputCount();
 * ```
 */
export function trackInput(target: Document): void {
  const record = (event: Event) => {
    inputs += 1;
    if (event.target !== null) lastInput.set(event.target, inputs);
  };
  target.addEventListener("input", record, true);
  target.addEventListener("change", record, true);
}

/**
 * How many input events have happened so far; a request remembers this when it is sent.
 *
 * @example
 * ```ts
 * const sentAt = inputCount();
 * ```
 */
export function inputCount(): number {
  return inputs;
}

/**
 * Whether the visitor changed `element` after the moment `sentAt` was taken.
 *
 * @example
 * ```ts
 * if (editedSince(input, sentAt)) keepTypedValue(input);
 * ```
 */
export function editedSince(element: Element, sentAt: number): boolean {
  return (lastInput.get(element) ?? 0) > sentAt;
}

/** How to find an element again after the morph replaced it. */
type Locator =
  | { readonly kind: "id"; readonly id: string }
  | { readonly kind: "name"; readonly selector: string; readonly index: number }
  | { readonly kind: "path"; readonly path: readonly number[] };

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function isField(element: Element | null): element is Field {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  );
}

function locate(root: Element, element: Element): Locator {
  if (element.id !== "") return { kind: "id", id: element.id };
  const name = element.getAttribute("name");
  if (name !== null) {
    const selector = `${element.localName}[name="${CSS.escape(name)}"]`;
    return { kind: "name", selector, index: [...root.querySelectorAll(selector)].indexOf(element) };
  }
  const path: number[] = [];
  for (let node: Element | null = element; node !== null && node !== root; node = node.parentElement) {
    const parent: Element | null = node.parentElement;
    if (parent === null) break;
    path.unshift([...parent.children].indexOf(node));
  }
  return { kind: "path", path };
}

function find(root: Element, locator: Locator): Element | null {
  if (locator.kind === "id") {
    const found = root.ownerDocument.getElementById(locator.id);
    return found !== null && root.contains(found) ? found : null;
  }
  if (locator.kind === "name") return root.querySelectorAll(locator.selector)[locator.index] ?? null;
  let node: Element | null = root;
  for (const index of locator.path) node = node?.children[index] ?? null;
  return node;
}

/** A field's current value, as the visitor sees it. */
interface FieldValue {
  readonly value: string;
  readonly checked: boolean;
  readonly selected: readonly boolean[];
}

function readField(field: Field): FieldValue {
  return {
    value: field.value,
    checked: field instanceof HTMLInputElement && field.checked,
    selected: field instanceof HTMLSelectElement ? [...field.options].map((option) => option.selected) : [],
  };
}

function writeField(field: Field, value: FieldValue): void {
  if (field instanceof HTMLSelectElement) {
    [...field.options].forEach((option, index) => (option.selected = value.selected[index] ?? false));
  } else if (field instanceof HTMLInputElement && (field.type === "checkbox" || field.type === "radio")) {
    field.checked = value.checked;
  } else if (field.value !== value.value) field.value = value.value;
}

/** Sets a field back to the value the server rendered (its default value). */
function resetToServer(field: Field): void {
  if (field instanceof HTMLSelectElement) {
    for (const option of field.options) option.selected = option.defaultSelected;
  } else if (field instanceof HTMLInputElement && (field.type === "checkbox" || field.type === "radio")) {
    field.checked = field.defaultChecked;
  } else if (field.value !== field.defaultValue) field.value = field.defaultValue;
}

interface SavedField {
  readonly element: Field;
  readonly locator: Locator;
  readonly value: FieldValue;
  readonly typedSince: boolean;
}

interface SavedScroll {
  readonly element: Element;
  readonly locator: Locator;
  readonly top: number;
  readonly left: number;
}

/** What {@link saveView} remembers and {@link restoreView} puts back. */
export interface SavedView {
  readonly root: Element;
  readonly focus: { readonly element: HTMLElement; readonly locator: Locator } | null;
  readonly selection: {
    readonly start: number | null;
    readonly end: number | null;
    readonly direction: "forward" | "backward" | "none" | null;
  } | null;
  readonly fields: readonly SavedField[];
  readonly scrolls: readonly SavedScroll[];
  readonly windowScroll: { readonly x: number; readonly y: number };
}

function hasSelection(element: Element): element is HTMLInputElement | HTMLTextAreaElement {
  if (element instanceof HTMLTextAreaElement) return true;
  // `selectionStart` throws or is null on inputs without text selection (checkbox, number, email in some browsers).
  return element instanceof HTMLInputElement && /^(text|search|url|tel|password)$/.test(element.type);
}

/**
 * Remembers focus, selection, scroll positions and field values inside `root` before a morph. `sentAt` is the
 * {@link inputCount} when the request was sent: fields edited after it keep what the visitor typed.
 *
 * @example
 * ```ts
 * const view = saveView(root, sentAt);
 * morph(root, next);
 * restoreView(view);
 * ```
 */
export function saveView(root: Element, sentAt: number): SavedView {
  const active = root.ownerDocument.activeElement;
  const focused = active instanceof HTMLElement && root.contains(active) ? active : null;
  const selection =
    focused !== null && hasSelection(focused)
      ? { start: focused.selectionStart, end: focused.selectionEnd, direction: focused.selectionDirection }
      : null;
  const fields: SavedField[] = [];
  for (const element of root.querySelectorAll("input, textarea, select")) {
    if (!isField(element)) continue;
    fields.push({
      element,
      locator: locate(root, element),
      value: readField(element),
      typedSince: editedSince(element, sentAt),
    });
  }
  const scrolls: SavedScroll[] = [];
  for (const element of root.querySelectorAll("*")) {
    if (element.scrollTop !== 0 || element.scrollLeft !== 0) {
      scrolls.push({ element, locator: locate(root, element), top: element.scrollTop, left: element.scrollLeft });
    }
  }
  const view = root.ownerDocument.defaultView;
  return {
    root,
    focus: focused === null ? null : { element: focused, locator: locate(root, focused) },
    selection,
    fields,
    scrolls,
    windowScroll: { x: view?.scrollX ?? 0, y: view?.scrollY ?? 0 },
  };
}

/** The element now standing for `element`: itself while it is still in the component, else its equivalent. */
function current(root: Element, element: Element, locator: Locator): Element | null {
  return root.contains(element) ? element : find(root, locator);
}

/**
 * Puts back what {@link saveView} remembered. A bound field (`data-w-bind`) takes the server's new value unless
 * the visitor typed in it after the request was sent; any other field keeps what the visitor typed.
 *
 * @example
 * ```ts
 * restoreView(view);
 * ```
 */
export function restoreView(saved: SavedView): void {
  const { root } = saved;
  for (const field of saved.fields) {
    const target = current(root, field.element, field.locator);
    if (!isField(target)) continue;
    const bound = target.hasAttribute("data-w-bind");
    if (bound && !field.typedSince) resetToServer(target);
    else if (field.typedSince || target !== field.element) writeField(target, field.value);
    // The replacement continues where the visitor's field left off, for the next request too.
    if (target !== field.element && field.typedSince) lastInput.set(target, lastInput.get(field.element) ?? 0);
  }

  if (saved.focus !== null) {
    const target = current(root, saved.focus.element, saved.focus.locator);
    if (target instanceof HTMLElement && root.ownerDocument.activeElement !== target) {
      target.focus({ preventScroll: true });
    }
    const selection = saved.selection;
    if (selection !== null && target !== null && hasSelection(target)) {
      const focused = saved.focus.element;
      const field = saved.fields.find((item) => item.element === focused);
      // Only when the text is what the visitor was selecting in; a new server value puts the caret at its end.
      if (field?.value.value === target.value) {
        target.setSelectionRange(selection.start, selection.end, selection.direction ?? undefined);
      }
    }
  }

  for (const scroll of saved.scrolls) {
    const target = current(root, scroll.element, scroll.locator);
    if (target === null) continue;
    if (target.scrollTop !== scroll.top) target.scrollTop = scroll.top;
    if (target.scrollLeft !== scroll.left) target.scrollLeft = scroll.left;
  }
  const view = root.ownerDocument.defaultView;
  if (view !== null && (view.scrollX !== saved.windowScroll.x || view.scrollY !== saved.windowScroll.y)) {
    view.scrollTo(saved.windowScroll.x, saved.windowScroll.y);
  }
}
