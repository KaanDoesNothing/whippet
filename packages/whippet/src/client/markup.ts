/**
 * Reads the runtime-neutral attributes the compiler writes inside a live component (decision 0170):
 * `data-w-on`, `data-w-bind` and `data-w-pending`. Pure string-in, data-out functions: anything malformed is
 * ignored rather than trusted, so a broken attribute disables one handler, never the page.
 */

/** One `on:` handler that calls an action, from `data-w-on`. */
export interface Handler {
  /** DOM event name, such as `click` or `keydown`. */
  readonly event: string;
  readonly modifiers: readonly string[];
  /** The action to call. */
  readonly action: string;
  /** Arguments the server captured while rendering. */
  readonly args: readonly unknown[];
}

/** One `bind:` from `data-w-bind`: the element property and the state path it writes. */
export interface Binding {
  readonly property: "value" | "checked";
  /** A state name, or a dotted path into it (`form.name`). */
  readonly path: string;
}

/** One `attribute={pending(action)}` from `data-w-pending`. */
export interface PendingAttribute {
  readonly attribute: string;
  /** The action whose requests it follows, or `null` for `pending()`, which follows every action. */
  readonly action: string | null;
}

const EVENT = /^[a-zA-Z][\w:-]*$/;
const NAME = /^[A-Za-z_$][\w$]*$/;
const PATH = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
const ATTRIBUTE = /^[a-zA-Z][\w:.-]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The handlers of a `data-w-on` attribute (JSON). Entries that do not have the contract's shape are skipped.
 *
 * @example
 * ```ts
 * parseHandlers('[{"event":"click","modifiers":[],"action":"remove","args":[3]}]');
 * // [{ event: "click", modifiers: [], action: "remove", args: [3] }]
 * ```
 */
export function parseHandlers(json: string | null): Handler[] {
  if (json === null) return [];
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const handlers: Handler[] = [];
  for (const entry of data) {
    if (!isRecord(entry)) continue;
    const { event, modifiers, action, args } = entry;
    if (typeof event !== "string" || !EVENT.test(event)) continue;
    if (typeof action !== "string" || !NAME.test(action)) continue;
    const list = Array.isArray(modifiers) ? modifiers.filter((item) => typeof item === "string") : [];
    handlers.push({ event, modifiers: list, action, args: Array.isArray(args) ? args : [] });
  }
  return handlers;
}

/** Splits `a:b c:d` into `[a, b]` pairs. The compiler separates entries with spaces; `;` is read the same. */
function pairs(text: string | null): [string, string][] {
  if (text === null) return [];
  return text
    .split(/[\s;]+/)
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map((part) => {
      const colon = part.indexOf(":");
      return colon === -1 ? [part, ""] : [part.slice(0, colon).trim(), part.slice(colon + 1).trim()];
    });
}

/**
 * The bindings of a `data-w-bind` attribute: `value:q`, or several separated by spaces.
 *
 * @example
 * ```ts
 * parseBindings("value:form.name"); // [{ property: "value", path: "form.name" }]
 * ```
 */
export function parseBindings(text: string | null): Binding[] {
  const bindings: Binding[] = [];
  for (const [property, path] of pairs(text)) {
    if ((property === "value" || property === "checked") && PATH.test(path)) bindings.push({ property, path });
  }
  return bindings;
}

/**
 * The attributes of a `data-w-pending` attribute: `disabled:save`, or `aria-busy:` for `pending()`, several
 * separated by spaces.
 *
 * @example
 * ```ts
 * parsePending("disabled:save aria-busy:"); // [{ attribute: "disabled", action: "save" }, { attribute: "aria-busy", action: null }]
 * ```
 */
export function parsePending(text: string | null): PendingAttribute[] {
  const attributes: PendingAttribute[] = [];
  for (const [attribute, action] of pairs(text)) {
    if (!ATTRIBUTE.test(attribute)) continue;
    // `on*` would turn a pending flag into an event handler attribute; the compiler never writes one.
    if (/^on/i.test(attribute)) continue;
    if (action === "" || NAME.test(action)) attributes.push({ attribute, action: action === "" ? null : action });
  }
  return attributes;
}

/**
 * Writes a pending flag the way the server writes boolean attributes (brief, "Attribute values"): bare or absent,
 * except `aria-*` and `data-*`, which get `"true"` or `"false"`.
 *
 * @example
 * ```ts
 * pendingValue("disabled", true); // ""
 * pendingValue("disabled", false); // null (remove it)
 * pendingValue("aria-busy", false); // "false"
 * ```
 */
export function pendingValue(attribute: string, pending: boolean): string | null {
  if (/^(aria|data)-/i.test(attribute)) return String(pending);
  return pending ? "" : null;
}
