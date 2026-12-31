/**
 * `callAction` (decision 0443): calls an action of a live component the way the browser runtime does. It takes
 * the signed snapshot from a real render of the page, posts it to the app's action endpoint as the test visitor,
 * and returns the answer with the new state decoded, so a test can call the next action on the result.
 */
import type { Session } from "../index";
import { signIn, type TestApp } from "./app";
import { queryHtml, type QueryableHtml } from "./query";

/** Where the browser runtime sends actions unless the config's `path` says otherwise. */
const DEFAULT_ACTION_PATH = "/_whippet";

/**
 * Which live component to call: the first one on a page, one by id or name on a page, or the component of an
 * earlier result (its latest snapshot).
 *
 * @example
 * ```ts
 * const target: ActionTarget = { page: "/todos", component: "TodoList" };
 * ```
 */
export type ActionTarget = string | { readonly page: string; readonly component?: string } | ActionResult;

/**
 * Options of {@link callAction}.
 *
 * @example
 * ```ts
 * const options: CallActionOptions = { as: { userId: 1 }, bindings: { draft: "Milk" } };
 * ```
 */
export interface CallActionOptions {
  /** Signs the visitor in with this session first (see `signIn`), so the snapshot is rendered for them. */
  readonly as?: Session;
  /** Values of `bind:` fields, as the browser runtime sends them with the action. */
  readonly bindings?: Readonly<Record<string, unknown>>;
}

/**
 * The answer to an action.
 *
 * @example
 * ```ts
 * const result = await callAction(app, "/counter", "add");
 * result.state.count; // 1
 * ```
 */
export interface ActionResult {
  readonly status: number;
  /** The component's new HTML with the query API, or `null` when the action redirected or failed. */
  readonly view: QueryableHtml | null;
  /** The new signed snapshot, or `null`. */
  readonly snapshot: string | null;
  /** The component id, for example `app/components/Counter`. */
  readonly component: string;
  /** The state in the new snapshot (or the old one when the action failed). */
  readonly state: Readonly<Record<string, unknown>>;
  /** Events the action dispatched with `dispatch()`. */
  readonly events: readonly unknown[];
  /** Field errors the action reported with `fail()`. */
  readonly errors: Readonly<Record<string, unknown>>;
  /** Where the action redirected, or `null`. */
  readonly redirect: string | null;
  /** The error message of a refused or failed action, or `null`. */
  readonly error: string | null;
  /** Whether the server asked the page to reload (an expired snapshot, or a new build). */
  readonly reload: boolean;
}

interface Snapshot {
  readonly component: string;
  readonly token: string;
  readonly state: Readonly<Record<string, unknown>>;
}

function decode(token: string): { c: string; s: Readonly<Record<string, unknown>> } | null {
  try {
    const payload = token.slice(0, token.lastIndexOf("."));
    const value: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof value !== "object" || value === null) return null;
    const c: unknown = Reflect.get(value, "c");
    const s: unknown = Reflect.get(value, "s");
    // The app signed this payload; `s` is the state record it wrote.
    return typeof c === "string" && typeof s === "object" && s !== null ? { c, s: s as Record<string, unknown> } : null;
  } catch {
    return null;
  }
}

const isResult = (target: ActionTarget): target is ActionResult => typeof target === "object" && "status" in target;

/** The live components on a page, in document order, by their snapshot attribute. */
function snapshotsOf(html: string): Snapshot[] {
  return queryHtml(html)
    .find("[data-whippet]")
    .flatMap((element) => {
      const token = element.attributes["data-whippet"] ?? "";
      const decoded = decode(token);
      return decoded === null ? [] : [{ component: decoded.c, token, state: decoded.s }];
    });
}

const matches = (component: string, wanted: string): boolean =>
  component === wanted || component.endsWith(`/${wanted}`) || component.split("#")[1] === wanted;

async function snapshotFor(app: TestApp, target: ActionTarget): Promise<Snapshot> {
  if (isResult(target)) {
    if (target.snapshot === null) throw new Error("callAction: the earlier action returned no snapshot to continue.");
    return { component: target.component, token: target.snapshot, state: target.state };
  }
  const page = typeof target === "string" ? target : target.page;
  const wanted = typeof target === "string" ? undefined : target.component;
  const response = await app.fetch(page);
  const html = await response.text();
  if (!response.ok) throw new Error(`callAction: GET ${page} answered ${String(response.status)}.`);
  const found = snapshotsOf(html).find((snapshot) => wanted === undefined || matches(snapshot.component, wanted));
  if (found === undefined) {
    const which = wanted === undefined ? "a live component" : `the live component ${JSON.stringify(wanted)}`;
    throw new Error(`callAction: ${page} has no ${which}.`);
  }
  return found;
}

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  // A JSON object from the endpoint; anything else counts as empty.
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/**
 * Calls action `name` of a live component with `args`, through the app's real action endpoint, as the test
 * visitor. The snapshot comes from rendering `target` (or from an earlier result), so guards, identity checks
 * and expiry work as in the browser.
 *
 * @example
 * ```ts
 * import { callAction, createTestApp } from "whippet-lang/test";
 *
 * const app = await createTestApp({ root });
 * const first = await callAction(app, "/counter", "add");
 * const second = await callAction(app, first, "add");
 * expect(second.state.count).toBe(2);
 * ```
 */
export async function callAction(
  app: TestApp,
  target: ActionTarget,
  name: string,
  args: readonly unknown[] = [],
  options: CallActionOptions = {},
): Promise<ActionResult> {
  if (options.as !== undefined) await signIn(app, options.as);
  const snapshot = await snapshotFor(app, target);
  const response = await app.fetch(app.config.path ?? DEFAULT_ACTION_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      snapshot: snapshot.token,
      action: name,
      args,
      ...(options.bindings === undefined ? {} : { bindings: options.bindings }),
    }),
  });
  const body = record(await response.json().catch(() => ({})));
  const next = typeof body.snapshot === "string" ? body.snapshot : null;
  return {
    status: response.status,
    view: typeof body.html === "string" ? queryHtml(body.html) : null,
    snapshot: next,
    component: snapshot.component,
    state: next === null ? snapshot.state : (decode(next)?.s ?? snapshot.state),
    events: Array.isArray(body.events) ? body.events : [],
    errors: record(body.errors),
    redirect: typeof body.redirect === "string" ? body.redirect : null,
    error: typeof body.error === "string" ? body.error : null,
    reload: body.reload === true,
  };
}
