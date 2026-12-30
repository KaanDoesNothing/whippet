/**
 * Reading a bound form field, shared by server bindings (sent with the next action, decision 0190) and client
 * bindings (written to client state, decision 0270).
 */

/**
 * The value a bound field holds, as a `t` schema (or client state) expects it: numbers from number and range
 * fields, an array from a multiple `select`, a boolean for `checked`.
 *
 * @example
 * ```ts
 * boundValue(ageInput, "value"); // 42
 * boundValue(agreeBox, "checked"); // true
 * ```
 */
export function boundValue(element: Element, property: "value" | "checked"): unknown {
  if (element instanceof HTMLInputElement) {
    if (property === "checked") return element.checked;
    // Numbers stay numbers for `t.Number()`; an empty or invalid field is sent as typed, and the schema decides.
    if ((element.type === "number" || element.type === "range") && element.value !== "") {
      return Number.isFinite(element.valueAsNumber) ? element.valueAsNumber : element.value;
    }
    return element.value;
  }
  if (element instanceof HTMLSelectElement && element.multiple) {
    return [...element.selectedOptions].map((option) => option.value);
  }
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return element.value;
  return null;
}
