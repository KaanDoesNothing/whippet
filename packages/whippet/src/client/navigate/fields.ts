/**
 * Values typed into a page's fields, written into the copy navigation keeps for back and forward (decision 0314),
 * so they come back too. A chunk of the navigation script (decisions 0647 and 0804), loaded only when a page that
 * is left has fields, and preloaded on pages whose HTML has one.
 */

/** The fields whose values a copy keeps; `FIELDS` in `./navigate.ts`. */
const FIELDS = "input, textarea, select";

/**
 * Writes the values of the fields in `page` into the same fields of `copy`, a clone of it. Passwords and files are
 * left out.
 *
 * @example
 * ```ts
 * copyFields(document, snapshotPage());
 * ```
 */
export function copyFields(page: Document, copy: Document): void {
  const copies = copy.querySelectorAll(FIELDS);
  page.querySelectorAll(FIELDS).forEach((field, index) => {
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
}
