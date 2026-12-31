/**
 * `renderComponent` (decision 0442): renders one compiled component in a test, without a server, with the context
 * a request would give it. Live components render too: their snapshot is signed with a test secret.
 */
import type { Component, Session } from "../index";
import { attachLive, liveConfig } from "../live/config";
import type { Content } from "../server/component";
import { renderPage } from "../server/render";
import { runtimeConfig } from "../runtime-config";
import { storage } from "../storage/registry";
import { mailer } from "../email/mailer";
import { logger } from "../log/index";
import { createFlagState, currentFlags, flagValues } from "../flags/store";
import { hmacKeys } from "../server/keys";
import { disabledSession } from "../session/handle";
import type { ResolvedContext, SessionHandle } from "../session/types";
import { queryHtml, type QueryableHtml } from "./query";
import { attachSignal } from "../server/cancel";

/**
 * The secret tests sign with when neither the options nor `WHIPPET_SECRET` give one.
 *
 * @example
 * ```ts
 * const html = await render(Page, {}, { secret: TEST_SECRET });
 * ```
 */
export const TEST_SECRET = "whippet-test-secret-not-for-production-0123456789";

/**
 * Options of {@link renderComponent}.
 *
 * @example
 * ```ts
 * const options: RenderComponentOptions = { context: { user: null }, session: { userId: 1 }, children: "<p>Hi</p>" };
 * ```
 */
export interface RenderComponentOptions {
  /** The app's per-request context (`ctx` in templates), as the plugin's `context` option would return it. */
  readonly context?: Readonly<Record<string, unknown>>;
  /** Session data as `ctx.session.data`; `null` (the default) is a signed-out visitor. */
  readonly session?: Session | null;
  /** Default content for `@children`, as HTML. */
  readonly children?: string;
  /** Named slots for `@render`, as HTML. */
  readonly slots?: Readonly<Record<string, string>>;
  /** Wraps the output in a page with `@whippetHead` handling, as a route render would. Defaults to `false`. */
  readonly page?: boolean;
  /** Key for signing a live component's snapshot. Defaults to `WHIPPET_SECRET`, else a fixed test secret. */
  readonly secret?: string;
}

/**
 * A rendered component: its HTML and the query API of {@link QueryableHtml}.
 *
 * @example
 * ```ts
 * const view = await renderComponent(Greeting, { name: "Ada" });
 * view.text("p"); // "Hello, Ada!"
 * ```
 */
export type RenderedComponent = QueryableHtml;

function sessionHandle(data: Session | null): SessionHandle {
  if (data === null) return disabledSession("/login");
  const fixed = () =>
    Promise.reject(new Error("renderComponent: the session is fixed; use createTestApp to change it."));
  return { id: "test-session", data, loginPath: "/login", set: fixed, clear: fixed, regenerate: fixed };
}

/**
 * The resolved context a component sees in a test: the given context, a `session` and the live configuration
 * that signs snapshots.
 *
 * @example
 * ```ts
 * const ctx = testContext({ context: { user: null } });
 * ```
 */
export function testContext(options: RenderComponentOptions = {}): ResolvedContext {
  const session = sessionHandle(options.session ?? null);
  // Object.create keeps the prototype-free shape the plugin gives contexts; the fields are copied next, and
  // `session`, `config` and `storage` are defined right below.
  const context = Object.assign(Object.create(null) as object, options.context ?? {}) as unknown as ResolvedContext;
  Object.defineProperty(context, "session", { value: session, enumerable: false });
  // The app's runtime config and storage, hidden like the plugin hides them (decisions 0405 and 0415).
  Object.defineProperty(context, "config", { value: runtimeConfig(), enumerable: false });
  Object.defineProperty(context, "storage", { value: storage(), enumerable: false });
  // The app's flags (default rules and stored overrides) and mailer, when an app configured them (decisions 0546
  // and 0548); a context that brings its own `flags` or `email` keeps them.
  const flags = currentFlags() ?? createFlagState({}, storage);
  if (!Object.hasOwn(context, "flags")) {
    const values = flagValues(flags, context, () => session.id ?? "guest");
    Object.defineProperty(context, "flags", { value: values, enumerable: false });
  }
  if (!Object.hasOwn(context, "email")) Object.defineProperty(context, "email", { get: mailer, enumerable: false });
  // The app's logger, as `ctx.log` (decision 0584), with a fixed request id so records are easy to find.
  if (!Object.hasOwn(context, "log")) {
    Object.defineProperty(context, "log", { value: logger().child({ requestId: "test" }), enumerable: false });
  }
  // `ctx.signal` never aborts here; a test passes `context: { signal }` to stop it itself (decision 0825).
  attachSignal(context, null);
  const secret = options.secret ?? Bun.env.WHIPPET_SECRET ?? TEST_SECRET;
  const live = liveConfig(
    {},
    {
      keys: hmacKeys(secret, "snapshot"),
      identity: () => session.id ?? "guest",
      production: false,
      log: () => undefined,
    },
  );
  attachLive(context, live);
  return context;
}

const content =
  (html: string): Content =>
  () =>
    Promise.resolve(html);

/**
 * Renders a compiled component with props and returns its HTML with a small query API. It runs the component's
 * real `render`, so escaping, defaults, slots and live snapshots are what the app would produce.
 *
 * @example
 * ```ts
 * import { renderComponent } from "whippet-lang/test";
 * import Greeting from "../app/components/Greeting.whip";
 *
 * const view = await renderComponent(Greeting, { name: "<Ada>" });
 * expect(view.text("p")).toBe("Hello, <Ada>!");
 * expect(view.html).toContain("&lt;Ada&gt;");
 * ```
 */
export async function renderComponent<Props>(
  component: Component<Props>,
  props: Props,
  options: RenderComponentOptions = {},
): Promise<RenderedComponent> {
  const context = testContext(options);
  const slots = Object.fromEntries(Object.entries(options.slots ?? {}).map(([name, html]) => [name, content(html)]));
  const html =
    options.page === true
      ? await renderPage(component, props, context)
      : await component.render(props, {
          context,
          children: options.children === undefined ? null : content(options.children),
          slots,
        });
  return queryHtml(html);
}
