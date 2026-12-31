/**
 * Autosaved drafts (decision 0534): a form with `data-autosave="<name>"` saves what the visitor types to
 * `localStorage` (or `sessionStorage` with `data-autosave-storage="session"`) under `whippet:draft:<name>`, puts
 * it back after a reload, and forgets it when the form is submitted. A submit the server refuses (a field comes
 * back with `aria-invalid="true"`) saves the draft again.
 *
 * Never saved: passwords, hidden and file fields, buttons, fields whose `autocomplete` names a password, a one-time
 * code or card details, and fields marked `data-autosave="off"`. Storage that throws (private mode, full, blocked)
 * leaves the form working without drafts.
 */
import { announce } from "./announce";
import { appLabels } from "./labels";

/** What a draft holds: one value per field name, a list for checkboxes and multiple selects with the same name. */
export type Draft = Record<string, string | string[]>;

const SKIPPED_TYPES: ReadonlySet<string> = new Set([
  "password",
  "hidden",
  "file",
  "submit",
  "button",
  "reset",
  "image",
]);
const SENSITIVE = /password|one-time-code|cc-/i;
/** After a submit, how long a refusal (`aria-invalid`) may take to come back and save the draft again. */
const REFUSAL_WINDOW_MS = 10_000;
const SAVE_DELAY_MS = 300;

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/**
 * Whether a form field may be saved in a draft.
 *
 * @example
 * ```ts
 * isDraftField(passwordInput); // false
 * ```
 */
export function isDraftField(element: Element): element is Field {
  if (!(
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  )) {
    return false;
  }
  if (element.name === "" || element.disabled || element.getAttribute("data-autosave") === "off") return false;
  if (element instanceof HTMLInputElement && SKIPPED_TYPES.has(element.type)) return false;
  return !SENSITIVE.test(element.getAttribute("autocomplete") ?? "");
}

function fields(form: HTMLFormElement): Field[] {
  return [...form.elements].filter(isDraftField);
}

/**
 * The draft of a form as it is now.
 *
 * @example
 * ```ts
 * readDraft(form); // { name: "Ada", topics: ["news"] }
 * ```
 */
export function readDraft(form: HTMLFormElement): Draft {
  const draft: Draft = {};
  for (const field of fields(form)) {
    const known = draft[field.name];
    if (isChoice(field)) {
      const list = Array.isArray(known) ? known : [];
      if (field.checked) list.push(field.value);
      draft[field.name] = list;
    } else if (field instanceof HTMLSelectElement && field.multiple) {
      draft[field.name] = [...field.selectedOptions].map((option) => option.value);
    } else if (known === undefined) draft[field.name] = field.value;
  }
  return draft;
}

function isChoice(field: Field): field is HTMLInputElement {
  return field instanceof HTMLInputElement && (field.type === "checkbox" || field.type === "radio");
}

/** Whether the field still has the value the page was rendered with. */
function untouched(field: Field): boolean {
  if (isChoice(field)) return field.checked === field.defaultChecked;
  if (field instanceof HTMLSelectElement)
    return [...field.options].every((option) => option.selected === option.defaultSelected);
  return field.value === field.defaultValue;
}

/**
 * Puts a draft back into the fields the visitor has not changed, and fires `input` and `change` on each so live
 * and client bindings see the values. Returns how many fields changed.
 *
 * @example
 * ```ts
 * applyDraft(form, { name: "Ada" }); // 1
 * ```
 */
export function applyDraft(form: HTMLFormElement, draft: Draft): number {
  let changed = 0;
  for (const field of fields(form)) {
    const saved = draft[field.name];
    if (saved === undefined || !untouched(field)) continue;
    const values = Array.isArray(saved) ? saved : [saved];
    let differs = false;
    if (isChoice(field)) {
      const checked = values.includes(field.value);
      differs = checked !== field.checked;
      field.checked = checked;
    } else if (field instanceof HTMLSelectElement && field.multiple) {
      for (const option of field.options) {
        const selected = values.includes(option.value);
        if (selected !== option.selected) differs = true;
        option.selected = selected;
      }
    } else {
      const value = values[0] ?? "";
      differs = value !== field.value;
      field.value = value;
    }
    if (!differs) continue;
    changed += 1;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }
  return changed;
}

function storageOf(form: HTMLFormElement): Storage | null {
  try {
    return form.getAttribute("data-autosave-storage") === "session" ? sessionStorage : localStorage;
  } catch {
    return null;
  }
}

function parse(text: string | null): Draft | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const draft: Draft = {};
    for (const [name, item] of Object.entries(value)) {
      if (typeof item === "string") draft[name] = item;
      else if (Array.isArray(item)) draft[name] = item.filter((entry): entry is string => typeof entry === "string");
    }
    return draft;
  } catch {
    return null;
  }
}

const watched = new WeakSet<HTMLFormElement>();

/**
 * Starts autosaving one form, once: restores its draft, saves on every change, clears on submit.
 *
 * @example
 * ```ts
 * for (const form of document.querySelectorAll("form[data-autosave]")) watchDraft(form);
 * ```
 */
export function watchDraft(form: HTMLFormElement): void {
  const name = form.getAttribute("data-autosave") ?? "";
  if (watched.has(form) || name === "" || name === "off") return;
  watched.add(form);
  const key = `whippet:draft:${name}`;
  const storage = storageOf(form);
  const write = (draft: Draft | null) => {
    try {
      if (draft === null) storage?.removeItem(key);
      else storage?.setItem(key, JSON.stringify(draft));
    } catch {
      // Full or blocked: the form keeps working, without a draft.
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      write(readDraft(form));
    }, SAVE_DELAY_MS);
  };

  let saved: Draft | null;
  try {
    saved = parse(storage?.getItem(key) ?? null);
  } catch {
    // Reading can throw too (blocked storage).
    saved = null;
  }
  if (saved !== null && applyDraft(form, saved) > 0) {
    announce(form.getAttribute("data-restored") ?? appLabels().restored);
  }

  form.addEventListener("input", save);
  form.addEventListener("change", save);
  form.addEventListener("submit", () => {
    clearTimeout(timer);
    const draft = readDraft(form);
    write(null);
    // A refused submit comes back with an invalid field; the draft is still wanted then.
    const refused = new MutationObserver(() => {
      if (form.querySelector('[aria-invalid="true"]') === null) return;
      refused.disconnect();
      write(draft);
    });
    refused.observe(form, { subtree: true, attributes: true, attributeFilter: ["aria-invalid"], childList: true });
    setTimeout(() => {
      refused.disconnect();
    }, REFUSAL_WINDOW_MS);
  });
}
