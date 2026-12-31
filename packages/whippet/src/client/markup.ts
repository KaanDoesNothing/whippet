/**
 * Reads the runtime-neutral attributes the compiler writes (decisions 0170 and 0270): `data-w-on`, `data-w-bind`,
 * `data-w-pending`, and the `name:<function index>` lists of client components. Pure string-in, data-out
 * functions: anything malformed is ignored rather than trusted, so a broken attribute disables one handler, never
 * the page.
 */
import { toText } from "../server/escape";
import { BLOCKED_URL, isSafeUrlValue, isUrlAttribute } from "../server/url";

/** One `on:` handler that calls an action, from `data-w-on`. */
export interface ActionHandler {
  /** DOM event name, such as `click` or `keydown`. */
  readonly event: string;
  readonly modifiers: readonly string[];
  /** The action to call. */
  readonly action: string;
  /** Arguments the server captured while rendering. */
  readonly args: readonly unknown[];
}

/** One `on:` handler that runs a compiled function of the client module (decision 0270). */
export interface FnHandler {
  readonly event: string;
  readonly modifiers: readonly string[];
  /** Index into the module's `fns`. */
  readonly fn: number;
  /** The server values a handler forwarded from a component call reads (decision 0671), by exact path. */
  readonly cap?: Readonly<Record<string, unknown>>;
}

/**
 * A binding on a component call (decision 0671): the callee's `<prop>change` event writes its `detail` to `bind`.
 */
export interface BindHandler {
  readonly event: string;
  readonly modifiers: readonly string[];
  /** The state path the event's `detail` is written to. */
  readonly bind: string;
}

/**
 * A `data-w-on` entry: an action call, a compiled function, or a binding. `up` is set on a handler forwarded from a
 * component call into a callee with a browser root of its own: the number of roots to skip (decision 0671).
 */
export type Handler = (ActionHandler | FnHandler | BindHandler) & { readonly up?: number };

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

function isIndex(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * A JSON object attribute (`data-w-state`, `data-w-cap`), or `null` when it is missing or not an object.
 *
 * @example
 * ```ts
 * parseObject('{"open":false}'); // { open: false }
 * parseObject("[1]"); // null
 * ```
 */
export function parseObject(json: string | null): Record<string, unknown> | null {
  if (json === null) return null;
  try {
    const data: unknown = JSON.parse(json);
    return isRecord(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * The `name:index` entries of `data-w-attr`, `data-w-class` and `data-w-style`, separated by spaces. The index
 * follows the last colon, so names may contain one (`xlink:href`, Tailwind's `md:hidden`).
 *
 * @example
 * ```ts
 * parseIndexed("href:2 md:hidden:3"); // [["href", 2], ["md:hidden", 3]]
 * ```
 */
export function parseIndexed(text: string | null): [string, number][] {
  const out: [string, number][] = [];
  for (const part of text?.split(/\s+/) ?? []) {
    const colon = part.lastIndexOf(":");
    const index = part.slice(colon + 1);
    if (colon > 0 && /^\d+$/.test(index)) out.push([part.slice(0, colon), Number(index)]);
  }
  return out;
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
    const { event, modifiers, action, args, fn, bind, up, cap } = entry;
    if (typeof event !== "string" || !EVENT.test(event)) continue;
    const list = Array.isArray(modifiers) ? modifiers.filter((item) => typeof item === "string") : [];
    const skip = isIndex(up) && up > 0 ? { up } : {};
    if (isIndex(fn)) handlers.push({ event, modifiers: list, fn, ...skip, ...(isRecord(cap) ? { cap } : {}) });
    else if (typeof action === "string" && NAME.test(action)) {
      handlers.push({ event, modifiers: list, action, args: Array.isArray(args) ? args : [], ...skip });
    } else if (typeof bind === "string" && PATH.test(bind)) handlers.push({ event, modifiers: list, bind, ...skip });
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

/**
 * What `data-w-attr` writes for `name` (decision 0270), with the server's rules: `null`, `undefined` and `false`
 * remove the attribute (`null` is returned) and `true` writes it bare, except `aria-*` and `data-*`, which get
 * `"true"` and `"false"`. A URL attribute (`href`, `src`, `srcset`, ...) whose value fails the server's own
 * `isSafeUrlValue` gets the server's blocked URL. Event handler attributes, `srcdoc` and `style` are refused:
 * `undefined` means "leave the attribute alone".
 *
 * @example
 * ```ts
 * attributeValue("aria-expanded", false); // "false"
 * attributeValue("href", "javascript:alert(1)"); // "about:invalid#whippet-unsafe-url"
 * attributeValue("onclick", "x()"); // undefined
 * ```
 */
export function attributeValue(name: string, value: unknown): string | null | undefined {
  const lower = name.toLowerCase();
  if (!ATTRIBUTE.test(name) || lower.startsWith("on") || lower === "srcdoc" || lower === "style") return undefined;
  const flag = /^(aria|data)-/.test(lower);
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return flag ? String(value) : value ? "" : null;
  const text = toText(value);
  return isUrlAttribute(lower) && !isSafeUrlValue(lower, text) ? BLOCKED_URL : text;
}
