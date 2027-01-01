/**
 * The round trip of a refused form post without JavaScript (decision 0452): the handler answers `303 See Other`
 * back to the form's page with the values and messages in a short-lived, encrypted cookie; the page reads them
 * once in its `@route` and the cookie is removed with that response. Reloading the page then shows a clean form,
 * and the browser's back button never re-posts.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { formSettings } from "./config";

/**
 * What a page shows after a refused post: what was typed (passwords and files excepted) and a message per field.
 *
 * @example
 * ```ts
 * const empty: Submitted = { values: {}, errors: {} };
 * ```
 */
export interface Submitted {
  readonly values: Readonly<Record<string, string | readonly string[]>>;
  readonly errors: Readonly<Record<string, string>>;
}

/** Long enough for the redirect to be followed; short enough that a later visit never sees it. */
const MAX_AGE = 60;
/** Browsers keep at least 4096 bytes per cookie, name and attributes included. */
const MAX_VALUE = 3600;
const AAD = new TextEncoder().encode("whippet-lang/form");
const IV_BYTES = 12;

/**
 * The names of the cookie that carries a refused post's values and messages back to its form, in production and
 * in development.
 *
 * @example
 * ```ts
 * FORM_COOKIES.production; // "__Secure-whippet-form"
 * ```
 */
export const FORM_COOKIES = { production: "__Secure-whippet-form", development: "whippet-form" } as const;

const cookieName = (production: boolean) => (production ? FORM_COOKIES.production : FORM_COOKIES.development);

/**
 * Whether `request` carries a refused post's values for its page. Such a request must reach the page, which shows
 * the messages, rather than a prerendered copy that shows none (decision 0913).
 *
 * @example
 * ```ts
 * hasFormCookie(new Request("https://example.com/contact", { headers: { cookie: "whippet-form=abc" } })); // true
 * ```
 */
export function hasFormCookie(request: Request): boolean {
  return (
    cookieValue(request, FORM_COOKIES.production) !== null || cookieValue(request, FORM_COOKIES.development) !== null
  );
}

/**
 * A URL path as a cookie's `Path`. `URL` leaves `;` in a path as it is, and in a `Set-Cookie` header it would end
 * the attribute, so a path such as `/contact;Domain=example.com` could add attributes (decision 0797).
 */
const cookiePath = (url: string): string => new URL(url, "http://localhost").pathname.replaceAll(";", "%3B");

interface Payload extends Submitted {
  /** The form's name, so a page with two forms shows each its own. */
  readonly form: string;
}

async function sealPayload(payload: Payload): Promise<string> {
  const keys = await formSettings().formKeys;
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plain = new TextEncoder().encode(
    JSON.stringify([payload.form, payload.values, payload.errors, Math.floor(Date.now() / 1000) + MAX_AGE]),
  );
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD }, keys.primary, plain);
  return Buffer.concat([iv, new Uint8Array(sealed)]).toString("base64url");
}

const isStrings = (value: unknown): value is Record<string, string | string[]> =>
  typeof value === "object" &&
  value !== null &&
  Object.values(value).every(
    (item) => typeof item === "string" || (Array.isArray(item) && item.every((part) => typeof part === "string")),
  );

async function openPayload(value: string): Promise<Payload | null> {
  if (value.length > MAX_VALUE * 2 || !/^[\w-]+$/.test(value)) return null;
  const bytes = new Uint8Array(Buffer.from(value, "base64url"));
  if (bytes.byteLength <= IV_BYTES) return null;
  for (const key of (await formSettings().formKeys).all) {
    let plain: ArrayBuffer;
    try {
      plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.subarray(0, IV_BYTES), additionalData: AAD },
        key,
        bytes.subarray(IV_BYTES),
      );
    } catch {
      continue;
    }
    const parsed: unknown = JSON.parse(new TextDecoder().decode(plain));
    if (!Array.isArray(parsed)) return null;
    const [form, values, errors, expires] = parsed as unknown[];
    if (typeof form !== "string" || typeof expires !== "number" || expires < Date.now() / 1000) return null;
    if (!isStrings(values) || !isStrings(errors)) return null;
    // `isStrings` allows arrays; messages are always strings, so array entries are dropped.
    const messages = Object.fromEntries(Object.entries(errors).filter((entry) => typeof entry[1] === "string"));
    return { form, values, errors: messages as Record<string, string> };
  }
  return null;
}

/** Keeps values only while the cookie stays small: longest values go first, messages always stay. */
async function fitting(payload: Payload): Promise<string> {
  let values = { ...payload.values };
  for (;;) {
    const sealed = await sealPayload({ ...payload, values });
    const longest = Object.entries(values).sort((a, b) => String(b[1]).length - String(a[1]).length)[0];
    if (sealed.length <= MAX_VALUE || longest === undefined) return sealed;
    values = Object.fromEntries(Object.entries(values).filter(([name]) => name !== longest[0]));
  }
}

/**
 * The `303` back to the form's page, carrying `submitted` for it.
 *
 * @example
 * ```ts
 * return await retryResponse("contact", "/contact", { values: result.values, errors: result.errors });
 * ```
 */
export async function retryResponse(form: string, to: string, submitted: Submitted): Promise<Response> {
  if (!to.startsWith("/") || to.startsWith("//") || to.includes("\\")) {
    throw new TypeError(`form.retry(result, to): ${JSON.stringify(to)} must be a path on this site, like "/contact".`);
  }
  const path = cookiePath(to);
  const value = await fitting({ form, ...submitted });
  const secure = formSettings().production ? "; Secure" : "";
  return new Response(null, {
    status: 303,
    headers: {
      location: to,
      "set-cookie": `${cookieName(formSettings().production)}=${value}; Path=${path}; Max-Age=${MAX_AGE.toString()}; HttpOnly; SameSite=Lax${secure}`,
      "cache-control": "no-store",
    },
  });
}

interface Scope {
  readonly request: Request;
  readonly headers: Headers;
  /** Read once per request, whichever form asks first. */
  opened?: Promise<Payload | null>;
}

const scope = new AsyncLocalStorage<Scope>();

/**
 * Runs a page render with the request's form cookie in reach of `form.submitted()`; a read cookie is removed by a
 * `Set-Cookie` in `headers`, which the page's response carries.
 *
 * @example
 * ```ts
 * const html = await inFormScope(request, headers, () => renderEntry(entry, input));
 * ```
 */
export function inFormScope<T>(request: Request, headers: Headers, run: () => Promise<T>): Promise<T> {
  return scope.run({ request, headers }, run);
}

function cookieValue(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return null;
}

const EMPTY: Submitted = Object.freeze({ values: Object.freeze({}), errors: Object.freeze({}) });

/**
 * The values and messages of the form's last refused post, during a page render; empty otherwise (a live action,
 * a page reached without a refused post).
 *
 * @example
 * ```ts
 * const { values, errors } = await submittedFor("contact");
 * ```
 */
export async function submittedFor(form: string): Promise<Submitted> {
  const current = scope.getStore();
  if (current === undefined) return EMPTY;
  const production = formSettings().production;
  const name = cookieName(production);
  if (current.opened === undefined) {
    const value = cookieValue(current.request, name);
    current.opened = value === null ? Promise.resolve(null) : openPayload(value);
    if (value !== null) {
      const path = cookiePath(current.request.url);
      const secure = production ? "; Secure" : "";
      current.headers.append("set-cookie", `${name}=; Path=${path}; Max-Age=0; HttpOnly; SameSite=Lax${secure}`);
      // The page shows one visitor's own values: it must not be stored by a shared cache.
      current.headers.set("cache-control", "no-store");
    }
  }
  const payload = await current.opened;
  return payload?.form !== form ? EMPTY : { values: payload.values, errors: payload.errors };
}
