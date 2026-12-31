/**
 * The action request and its answers (decision 0170), and the one `fetch` that sends them. The answer is checked
 * field by field before the runtime acts on it.
 */
import { isSafeUrl } from "../server/url";

/**
 * What the runtime posts to the action endpoint.
 *
 * @example
 * ```ts
 * const body: ActionRequest = { snapshot, bindings: { draft: "Buy milk" }, action: "add", args: [] };
 * ```
 */
export type ActionRequest =
  | {
      readonly snapshot: string;
      readonly bindings: Readonly<Record<string, unknown>>;
      readonly action: string;
      readonly args: readonly unknown[];
    }
  // A refresh after the server published a topic the component listens to (decision 0424).
  | {
      readonly snapshot: string;
      readonly bindings: Readonly<Record<string, unknown>>;
      readonly refresh: true;
      /** The push event that asked for it, linked to its publish in traces (decision 0764). */
      readonly event?: string;
    };

/** An event from `dispatch(name, detail)` in an action. */
export interface DispatchedEvent {
  readonly name: string;
  readonly detail: unknown;
}

/**
 * How an action ended, as the runtime acts on it.
 *
 * @example
 * ```ts
 * const outcome: Outcome = { kind: "reload" };
 * ```
 */
export type Outcome =
  | {
      readonly kind: "update";
      readonly html: string;
      readonly snapshot: string;
      readonly events: DispatchedEvent[];
      /** The renewed `data-w-listen` token: a string, `null` to remove it, `undefined` when the component has none. */
      readonly listen?: string | null;
    }
  | { readonly kind: "redirect"; readonly location: string }
  | { readonly kind: "reload" }
  | { readonly kind: "error"; readonly status: number; readonly message: string | null }
  | { readonly kind: "offline" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function events(value: unknown): DispatchedEvent[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    isRecord(item) && typeof item.name === "string" && item.name !== ""
      ? [{ name: item.name, detail: item.detail ?? null }]
      : [],
  );
}

/**
 * Turns a status and parsed JSON body into an {@link Outcome}. Anything that is not one of the contract's answers
 * is an error, so a proxy's HTML error page never reaches the DOM.
 *
 * @example
 * ```ts
 * readOutcome(409, { reload: true }); // { kind: "reload" }
 * readOutcome(200, { redirect: "/login" }); // { kind: "redirect", location: "/login" }
 * ```
 */
export function readOutcome(status: number, body: unknown): Outcome {
  // 409: another build, an expired snapshot or an unknown component. 403: the snapshot belongs to another
  // session (signed out, or signed in as someone else); a fresh page gets a new one, or the guard sends the
  // visitor to the login page (decisions 0181 and 0190).
  if (status === 409 || status === 403) return { kind: "reload" };
  if (status === 200 && isRecord(body)) {
    if (typeof body.redirect === "string") return { kind: "redirect", location: body.redirect };
    if (typeof body.html === "string" && typeof body.snapshot === "string") {
      const listen = body.listen;
      return {
        kind: "update",
        html: body.html,
        snapshot: body.snapshot,
        events: events(body.events),
        ...(typeof listen === "string" || listen === null ? { listen } : {}),
      };
    }
  }
  const message = isRecord(body) && typeof body.error === "string" ? body.error : null;
  return { kind: "error", status, message };
}

/**
 * The location to navigate to for a redirect, or `null` when it is not an `http(s)` URL. Relative paths resolve
 * against the current page. The text must also pass the server's own URL allow-list (`isSafeUrl`), so the
 * browser and the server agree on what is safe.
 *
 * @example
 * ```ts
 * redirectTarget("/login", "https://app.example/todos"); // "https://app.example/login"
 * redirectTarget("javascript:alert(1)", "https://app.example/"); // null
 * ```
 */
export function redirectTarget(location: string, base: string): string | null {
  if (!isSafeUrl(location)) return null;
  try {
    const url = new URL(location, base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** A request that takes longer than this is treated as a network failure. */
const TIMEOUT_MS = 30_000;

/**
 * Posts one action and reads the answer. Never throws: a network failure, a timeout or an unreadable body are
 * outcomes too.
 *
 * @example
 * ```ts
 * const outcome = await sendAction("/_whippet", { snapshot, bindings: {}, action: "add", args: [] });
 * ```
 */
export async function sendAction(endpoint: string, request: ActionRequest): Promise<Outcome> {
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(request),
      credentials: "same-origin",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { kind: "offline" };
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON: a proxy's error page or a cut connection. The status still says what happened.
    if (response.status === 200) return { kind: "offline" };
  }
  return readOutcome(response.status, body);
}
